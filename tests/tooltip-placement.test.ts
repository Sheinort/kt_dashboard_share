import {expect,it} from 'vitest';
import {cursorTooltipPosition,tooltipPosition} from '../src/app/tooltip-placement';
it('prefers right, left, top, then bottom and clamps near viewport edges',()=>{
 const viewport={width:500,height:400},size={width:200,height:60};
 const rect={left:100,right:140,top:120,bottom:150,width:40,height:30};
 expect(tooltipPosition(rect,size,viewport)).toEqual({left:146,top:105});
 expect(tooltipPosition({...rect,left:360,right:400},size,viewport)).toEqual({left:154,top:105});
 expect(tooltipPosition({...rect,left:220,right:260},{width:300,height:60},viewport)).toEqual({left:90,top:54});
 expect(tooltipPosition({...rect,left:220,right:260,top:10,bottom:40},{width:300,height:60},viewport)).toEqual({left:90,top:46});
 expect(tooltipPosition({...rect,top:0,bottom:30},size,viewport).top).toBe(8);
});

it('places health help beside the cursor and flips left at the viewport edge',()=>{
 const size={width:120,height:40},viewport={width:500,height:400};
 expect(cursorTooltipPosition({x:200,y:100},size,viewport)).toEqual({left:212,top:80});
 expect(cursorTooltipPosition({x:480,y:100},size,viewport)).toEqual({left:348,top:80});
 expect(cursorTooltipPosition({x:200,y:5},size,viewport).top).toBe(8);
});

it('chooses an alternate side to avoid the active field and selector, and hides if no space remains',()=>{
 const rect={left:250,right:290,top:120,bottom:150,width:40,height:30},size={width:200,height:60},viewport={width:800,height:400};
 const entry={left:300,right:520,top:90,bottom:200,width:220,height:110};
 expect(tooltipPosition(rect,size,viewport,[entry])).toEqual({left:44,top:105});
 expect(cursorTooltipPosition({x:200,y:100},{width:120,height:40},viewport,[{...entry,left:210,right:340,top:60,bottom:120}])).toEqual({left:68,top:80});
 expect(tooltipPosition(rect,size,viewport,[{left:0,right:800,top:0,bottom:400,width:800,height:400}])).toBeNull();
});
