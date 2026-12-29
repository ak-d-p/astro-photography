# Independent stack review

> **Historical.** Stacking was removed from Night Arc on 2026-12-29 (issue #10), so `src/stack.js` is no longer on main. To repeat these commands, check out commit `05b7ce7`.

Lab researcher acting as skeptic. Experimental RGB preview only. Run from the project root using Node 24.

```sh
node --input-type=module <<'JS'
import {Stack} from './src/stack.js'
const w=320,h=240
let seed=91871
const rand=()=>((seed=Math.imul(48271,seed)>>>0)/4294967296)
const gauss=()=>Math.sqrt(-2*Math.log(1-rand()))*Math.cos(2*Math.PI*rand())
const field=(count=27)=>Array.from({length:count},()=>[50+220*rand(),35+170*rand(),70+110*rand()])
function frame(points=[],dx=0,dy=0,roll=0,sigma=1.25,noise=4){
  const data=new Float32Array(w*h)
  const rot=roll*Math.PI/180,c=Math.cos(rot),s=Math.sin(rot)
  for(const [u,v,f] of points){
    const a=dx+(u-160)*c-(v-120)*s+160,b=dy+(v-120)*c+(u-160)*s+120
    for(let y=Math.max(0,Math.floor(b-6));y<=Math.min(h-1,b+6);y++){
      for(let x=Math.max(0,Math.floor(a-6));x<=Math.min(w-1,a+6);x++){
        data[y*w+x]+=f*Math.exp(-.5*((x-a)**2+(y-b)**2)/sigma**2)
      }
    }
  }
  const pixels=new Uint8ClampedArray(4*w*h)
  for(let i=0;i<w*h;i++){
    const value=23+data[i]+noise*gauss()
    pixels[i*4]=pixels[i*4+1]=pixels[i*4+2]=value
    pixels[i*4+3]=255
  }
  return pixels
}
const p=field()
let stack=new Stack(w,h)
let first=stack.add(frame(p))
console.log('reference',first)
let errors=[],fails=0
for(let i=1;i<250;i++){
  const dx=rand()*80-40,dy=rand()*56-28
  const r=stack.add(frame(p,dx,dy))
  if(r.used)errors.push(Math.hypot(r.dx-dx,r.dy-dy))
  else fails++
}
console.log('translations',errors.length, fails,'RMS',Math.sqrt(errors.reduce((a,b)=>a+b*b,0)/errors.length),'max',Math.max(...errors),'variation',stack.noise)
for(const angle of [0.1,0.5,1,1.5,2,3,4,5,10]){
 console.log('roll',angle,stack.add(frame(p,0,0,angle)))
}
for(const sigma of [0.7,1,1.5,2,3,4,6]){
 console.log('blur',sigma,stack.add(frame(p,0,0,0,sigma)))
}
for(const n of [0,3,15,27,64]){
 let seedHits=0,matchHits=0
 for(let i=0;i<50;i++){
    const x=frame(field(n)),b=new Stack(w,h)
    seedHits+=+b.add(x).used
    matchHits+=+stack.add(x).used
 }
 console.log('unrelated',n,seedHits,matchHits)
}
JS
```



## Round 1 measurements

Author of stack implementation: processing. Reviewer and independent fixture author: lab. Source SHA-256 `2e18663b4dd517faaa1ec7cd45aa873027090e8b70da7a219b8a153ea4f99eaf`. Five supplied unit tests passed separately. These are synthetic checks of a translation-only preview, with independent Gaussian noise added to encoded grayscale values. No real phone or field conclusion is approved.

- At 320 × 240, one reference plus 249 translations all accepted. Drift RMS error 0.0457 px, worst 0.0938 px. Reference returned 26 candidates for 27 injected peaks. The pooled display variation went from 3.90 to 0.32 encoded levels. Interpolation, clipping, quantization and nonlinear display affect this figure. It cannot prove sensor SNR gain.
- Zero false matches to that reference in 250 unrelated frames. These five sets of 50 each had 0, 3, 15, 27 or 64 independently placed sources.
- The algorithm accepted a 1° roll as a translation (+0.40, −0.99 px), leaving spatially varying alignment error. It rejected 1.5° through 10° in this test. It rejected defocus at σ3 px but accepted σ4 and σ6 px. Candidate counts and alignment alone do not certify acceptable image quality.
- Separate blank test: change dimensions above to 960 × 540, restart the seed and replace everything from `const p=field()` onward with the following.

```js
for (const sigma of [1.5, 2.5, 3.5, 4]) {
  console.log('blank sky', sigma, new Stack(w,h).add(frame([],0,0,0,1,sigma)))
}
```

Zero real peaks. Detected 87, 26, 4 and 0 candidates, accepting the first three as references. A bad reference can strand the entire session. Asked the builder to address threshold rounding, defocus and residuals. Future probes need phone JPEG artifacts, gradients, clouds, airplane trails, terrestrial lights and rotation across a real FOV. Require independent sky trials and catalogue checks before any performance claim.


## Round 2

Source SHA-256 `6c2d2b3f6bc83b236dcd0b02796c8c6f47ad7097ba84879eba55f9cf04c539bd`. Reran after the builder added halo and residual checks and revised thresholding. 249/249 translations recovered, RMS 0.0382 px, worst 0.0831 px. No unrelated match in 250 trials. Rejected tested rolls of 0.5° and larger and defocus σ3, 4, 6. Accepted 0.1° and σ0.7 through 2. Rejected all four independent-noise blank references with zero candidates. All five unit tests passed.

A new holdout still failed. Box-filtered noise accepted as the reference with 58 candidates. Strong pixel correlation reduces the adjacent-pixel noise estimate. This is a possible failure mode for processed phone photos. Restart with the same 960 × 540 fixture, replacing everything from `const p=field()` onward as follows.

```js
const a=frame([],0,0,0,1,12)
const b=a.slice()
for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++) {
 const i=4*(y*w+x)
 let z=0
 for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++)z+=a[i+4*(j*w+k)]
 b.fill(z/9,i,i+3)
}
console.log(new Stack(w,h).add(b))
```

New low-contrast holdout at 320 × 240. At amplitude 25 on Gaussian noise σ4, only 2/10 frames accepted. At 30, 35 and 40 all ten accepted for each set, although one 40-amplitude frame yielded 28 candidates for only 27 injected sources. Protecting against false positives can reduce sensitivity. Candidate counts cannot be reported as verified stars. Restart the original fixture and replace everything from `const p=field()` onward with

```js
for (const f of [25,30,35,40]) {
 const p=field().map(([x,y])=>[x,y,f])
 const st=new Stack(w,h)
 const good=[]
 for(let i=0;i<10;i++){
  const r=st.add(frame(p,i*.5,-i*.4))
  if(r.used)good.push(r.stars)
 }
 console.log('Faint',f,good)
}
```

## Round 3

Source SHA-256 `54ffc2c18e3bdf982e2a4527050d7b269553a96174328ad3bd39ebac66b9d576`. Independently reran all fixtures after the builder revised the noise estimate to include larger pixel separations. The box-filtered blank was rejected with zero candidates. All four other blanks also rejected with zero candidates. Recovered 249/249 translations with RMS error 0.0382 px and worst 0.0831 px. No unrelated matches. Roll, defocus and low-contrast results unchanged from round 2. Six supplied unit tests passed.

**Decision** Keep the preview experimental. The low-amplitude loss and extra peak remain. No proof about a particular phone, star identity, or actual sky performance follows from these fixtures. Next test the same rejection policy on independent, manually reviewed real phone sequences with held-out sky fields, without tuning on the evaluation set.
