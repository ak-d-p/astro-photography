import { Capacitor } from '@capacitor/core'
import { Filesystem, Directory } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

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

export async function download(blob, name) {
  if (!blob) throw Error('Could not encode the preview. Retry after processing finishes.')
  if (native) {
    const data = await new Promise((resolve, reject) => {
      const file = new FileReader()
      file.onload = () => resolve(file.result.split(',')[1])
      file.onerror = () => reject(file.error)
      file.readAsDataURL(blob)
    })
    const file = await Filesystem.writeFile({
      directory,
      path: folder + '/' + name,
      data,
      recursive: true,
    })
    // Android may read the file after the share sheet closes. Keep it until session deletion.
    await Share.share({ files: [file.uri], dialogTitle: 'Export ' + name })
    return
  }
  const a = document.createElement('a')
  a.download = name
  a.href = URL.createObjectURL(blob)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
