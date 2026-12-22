import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSignaturePixels, fitPlacement } from '../website/signature.mjs';

function raster(w,h,color) {
  const data = new Uint8ClampedArray(w*h*4);
  for (let i=0;i<data.length;i+=4) data.set(color,i);
  return data;
}
function pixel(data,w,x,y,color) { data.set(color,4*(y*w+x)); }

test('transparent drawing pad trims exactly to visible ink boundaries', () => {
  const data=raster(40,20,[0,0,0,0]);
  pixel(data,40,8,6,[20,30,40,255]); pixel(data,40,29,14,[20,30,40,255]);
  const result=cleanSignaturePixels(data,40,20,false);
  assert.deepEqual([result.minX,result.minY,result.width,result.height],[8,6,22,9]);
  assert.equal(result.pixels[3],255);
});
test('light paper is removed and blue ink remains cropped and proportional', () => {
  const data=raster(60,40,[246,244,240,255]);
  for (let y=12;y<19;y++) for (let x=14;x<45;x++) pixel(data,60,x,y,[18,39,155,255]);
  pixel(data,60,29,15,[246,244,240,255]);
  const result=cleanSignaturePixels(data,60,40,true);
  assert.equal(result.paperRemoved,true);
  assert.deepEqual([result.minX,result.minY,result.width,result.height],[14,12,31,7]);
  assert.ok(result.pixels[2] > result.pixels[0]);
  assert.equal(result.pixels[(3*31+15)*4+3],0);
});
test('blank paper and empty pad do not create a signature', () => {
  assert.equal(cleanSignaturePixels(raster(20,20,[255,255,255,255]),20,20,true),null);
  assert.equal(cleanSignaturePixels(raster(20,20,[0,0,0,0]),20,20,false),null);
});
test('transparent PNG keeps its original ink colors and alpha', () => {
  const data=raster(20,20,[0,0,0,0]);
  pixel(data,20,4,5,[2,90,155,145]);
  const result=cleanSignaturePixels(data,20,20,true);
  assert.equal(result.paperRemoved,false);
  assert.deepEqual(Array.from(result.pixels),[2,90,155,145]);
});
test('resize permits very small and full-page width, fits bounds without distortion', () => {
  assert.deepEqual(fitPlacement({x:.58,y:.79,width:1},4,.7),{x:0,y:.79,width:1});
  assert.equal(fitPlacement({x:.2,y:.1,width:.015},3,.7).width,.015);
  const tall=fitPlacement({x:.8,y:.9,width:1},.25,.8);
  assert.ok(Math.abs(tall.width * .8/.25 - 1) < 1e-9);
  assert.ok(tall.x + tall.width <= 1 && tall.y + tall.width*.8/.25 <= 1+1e-9);
});
