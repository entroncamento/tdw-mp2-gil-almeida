import { describe,expect,it } from 'vitest';
import { containRect,coverTransform,isPlainNavigation,stableRect } from '../features/catalogue/motion/recordTransition';
import { retrySeconds } from '../features/catalogue/motion/retrySeconds';
const a = {x:10,y:20,width:100,height:100};
const b = {x:50,y:80,width:400,height:400};
const click = {button:0,defaultPrevented:false,ctrlKey:false,metaKey:false,shiftKey:false,altKey:false};
describe('record navigation',()=>{
  it('calculates forward cover expansion',()=>expect(coverTransform(a,b)).toBe('translate(40px, 60px) scale(4, 4)'));
  it('calculates reverse cover contraction',()=>expect(coverTransform(b,a)).toBe('translate(-40px, -60px) scale(0.25, 0.25)'));
  it('rejects invalid and empty bounds',()=>{expect(coverTransform({...a,width:0},b)).toBeNull();expect(coverTransform(a,{...b,y:NaN})).toBeNull();});
  it('does not intercept modified or cancelled navigation',()=>{expect(isPlainNavigation(click)).toBe(true);expect(isPlainNavigation({...click,ctrlKey:true})).toBe(false);expect(isPlainNavigation({...click,button:1})).toBe(false);expect(isPlainNavigation({...click,defaultPrevented:true})).toBe(false);});
});
describe('retry hint',()=>{
  it('counts down until the server retry window ends',()=>{expect(retrySeconds(1000,3000,2100)).toBe(2);expect(retrySeconds(1000,3000,4000)).toBe(0);});
  it('does not invent a wait when no valid hint exists',()=>{expect(retrySeconds(1000,undefined,1000)).toBe(0);expect(retrySeconds(1000,Infinity,1000)).toBe(0);});
});

describe('record geometry', () => {
  it('centres a square cover in a wide object stage', () => {
    expect(containRect({x:10,y:20,width:600,height:400},500,500)).toEqual({x:110,y:20,width:400,height:400});
  });
  it('preserves a non-square scan inside a square slot', () => {
    expect(containRect({x:0,y:0,width:300,height:300},600,300)).toEqual({x:0,y:75,width:300,height:150});
  });
  it('rejects invalid image or slot geometry', () => {
    expect(containRect(a,0,500)).toBeNull();
    expect(containRect({...a,height:Infinity},500,500)).toBeNull();
    expect(containRect({...a,x:NaN},500,500)).toBeNull();
  });
  it('recognises subpixel stability but not scroll or layout movement', () => {
    expect(stableRect(a,{...a,x:10.4})).toBe(true);
    expect(stableRect(a,{...a,y:21})).toBe(false);
    expect(stableRect(a,{...a,width:101})).toBe(false);
  });
  it('expands contained bounds at a uniform scale', () => {
    const start = containRect(a,500,500)!;
    const end = containRect({x:0,y:0,width:600,height:400},500,500)!;
    expect(coverTransform(start,end)).toBe('translate(90px, -20px) scale(4, 4)');
  });
});
