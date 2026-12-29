import test from 'node:test'
import assert from 'node:assert/strict'
import {sky,pointing,separation,delta,shake} from '../src/sky.js'

test('rear normal is upward with the screen down and east for a right turn',()=>{
  assert.equal(pointing({alpha:0,beta:180,gamma:0}).alt,90)
  assert.equal(pointing({alpha:270,beta:90,gamma:0}).az,90)
  assert.equal(pointing({alpha:null,beta:90,gamma:0}),null)
  assert.equal(delta(359),-1)
  assert.ok(Math.abs(separation({az:359,alt:0},{az:1,alt:0})-2)<1e-6)
  assert.equal(shake([]),null)
  assert.equal(shake([2,2,2,2,2]),2)
})

test('Polaris marks north, equinox noon near zenith at equator',()=>{
  const date=new Date('2026-03-20T12:00:00Z')
  const p=sky(51,0,date).targets.find(s=>s.name==='Polaris')
  assert.ok(Math.abs(p.alt-51)<1 && Math.abs(delta(p.az))<2)
  assert.ok(sky(0,0,date).daylight>87)
  assert.ok(sky(0,180,date).daylight< -87)
})
