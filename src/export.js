import { Capacitor } from '@capacitor/core'
import { Filesystem, Directory } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { Zip } from './archive.js'

const folder = 'night-arc-exports'
const directory = Directory.Cache
export const native = Capacitor.isNativePlatform()

export async function clearExports() {
  if (!native) return
  const { files } = await Filesystem.readdir({ path: '', directory })
  if (files.some((f) => f.name === folder)) {
    await Filesystem.rmdir({ directory, path: folder, recursive: true })
  }
}

export async function share(uri, name) {
  await Share.share({ files: [uri], dialogTitle: 'Export ' + name })
}

function base64(blob) {
  return new Promise((resolve, reject) => {
    const file = new FileReader()
    file.onload = () => resolve(file.result.split(',')[1])
    file.onerror = () => reject(file.error)
    file.readAsDataURL(blob)
  })
}

export async function download(blob, name) {
  if (native) {
    const data = await base64(blob)
    const file = await Filesystem.writeFile({
      directory,
      path: folder + '/' + name,
      data,
      recursive: true,
    })
    // Android may read the file after the share sheet closes. Keep it until session deletion.
    await share(file.uri, name)
    return
  }
  const a = document.createElement('a')
  a.download = name
  a.href = URL.createObjectURL(blob)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}

// The native bridge takes text only. Pieces keep a large RAW file out of one huge string.
const piece = 3 * 1024 * 1024

export async function writeNative(files, path, blob, signal) {
  const target = { directory: Directory.Documents, path }
  const size = async () => (await files.stat(target)).size
  // Originals never change. A file of the same size is complete, so a retry continues from there.
  if ((await size().catch(() => -1)) === blob.size) return
  try {
    for (let start = 0; start < blob.size; start += piece) {
      signal.throwIfAborted()
      const data = await base64(blob.slice(start, start + piece))
      if (start) await files.appendFile({ ...target, data })
      else await files.writeFile({ ...target, data, recursive: true })
    }
    if ((await size()) !== blob.size) throw new Error('The phone saved an incomplete file.')
  } catch (error) {
    await files.deleteFile(target).catch(() => {})
    throw error
  }
}

// Copies a RAW original inside the phone, because it is too large for the bridge.
export async function copyNative(files, { name, bytes }, path, signal) {
  signal.throwIfAborted()
  const target = { directory: Directory.Documents, path }
  const size = async () => (await files.stat(target)).size
  const present = await size().catch(() => -1)
  if (present === bytes) return
  if (present >= 0) await files.deleteFile(target)
  try {
    await files.copy({
      from: 'night-arc-originals/' + name + '.dng',
      directory: Directory.Data,
      to: path,
      toDirectory: Directory.Documents,
    })
    if ((await size()) !== bytes) throw new Error('The phone saved an incomplete RAW file.')
  } catch (error) {
    await files.deleteFile(target).catch(() => {})
    throw error
  }
}

async function writeFolder(root, path, blob, signal) {
  const names = path.split('/')
  const file = names.pop()
  let folder = root
  for (const name of names) folder = await folder.getDirectoryHandle(name, { create: true })
  const stream = await (await folder.getFileHandle(file, { create: true })).createWritable()
  // The browser keeps the old file, if any, until this pipe finishes.
  await blob.stream().pipeTo(stream, { signal })
}

// Chooses where a whole session goes. Call it directly from a tap, because browsers require that
// for the folder picker. Resolves to null when the user closes the picker.
export async function openDestination(session, signal) {
  if (native) {
    const root = 'Night Arc/' + session
    return {
      write: (path, blob) => writeNative(Filesystem, root + '/' + path, blob, signal),
      copyRaw: (path, raw) => copyNative(Filesystem, raw, root + '/' + path, signal),
      finish: () => 'Saved in Documents/' + root + '.',
    }
  }
  const name = 'night-arc-' + session
  if (globalThis.showDirectoryPicker) {
    let root
    try {
      root = await showDirectoryPicker({ id: 'night-arc', mode: 'readwrite' })
    } catch (error) {
      if (error.name === 'AbortError') return null
      throw error
    }
    return {
      write: (path, blob) => writeFolder(root, name + '/' + path, blob, signal),
      finish: () => 'Saved in ' + root.name + '/' + name + '.',
    }
  }
  const zip = new Zip(signal)
  return {
    write: (path, blob, meta) => zip.add(name + '/' + path, blob, meta.receivedAt),
    finish: async () => {
      await download(zip.finish(), name + '.zip')
      return 'Download started: ' + name + '.zip. Check that it finishes, then unzip it.'
    },
  }
}
