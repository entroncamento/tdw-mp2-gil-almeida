import { describe,expect,it } from 'vitest';
import { coverTransform,isPlainNavigation } from '../features/catalogue/motion/recordTransition';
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
