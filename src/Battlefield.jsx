import { useEffect, useRef } from "react";
import { manhattanDistance } from "./engine/combat.mjs";

const terrain = [
  [0,0,0,1,1,0,0,0], [0,2,0,1,0,0,3,0], [0,0,0,0,0,0,0,0], [1,1,0,0,2,0,0,0], [0,0,0,0,0,0,1,1], [0,3,0,0,0,0,0,0],
];

export function Battlefield({ pulse, hero, foes, selectedId, movement, mode, onCell }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current; const context = canvas.getContext("2d"); const cell = 58;
    context.clearRect(0,0,canvas.width,canvas.height); context.fillStyle="#171417"; context.fillRect(0,0,canvas.width,canvas.height);
    terrain.forEach((row,y)=>row.forEach((value,x)=>{ context.fillStyle = value===1?"#39353a":value===2?"#694839":value===3?"#315b50":"#222126"; context.fillRect(x*cell+2,y*cell+2,cell-4,cell-4); if(mode==="move"&&!value&&manhattanDistance(hero,{x,y})<=movement){context.fillStyle="#d5b45624";context.fillRect(x*cell+6,y*cell+6,cell-12,cell-12);} context.strokeStyle="#756d7455"; context.strokeRect(x*cell+.5,y*cell+.5,cell-1,cell-1); }));
    const unit=(unit,color,isSelected=false)=>{if(unit.hp<=0){context.fillStyle="#6a2f36";context.fillRect(unit.x*cell+18,unit.y*cell+26,22,6);return;}context.beginPath();context.arc(unit.x*cell+cell/2,unit.y*cell+cell/2,18+(isSelected?pulse:0),0,Math.PI*2);context.fillStyle=color;context.fill();if(isSelected){context.lineWidth=3;context.strokeStyle="#fff1b8";context.stroke();}context.fillStyle="#171417";context.font="bold 12px serif";context.textAlign="center";context.fillText(unit.label,unit.x*cell+cell/2,unit.y*cell+cell/2+4);};
    unit(hero,"#d8b15a"); foes.forEach((foe)=>unit(foe,"#a84e58",foe.id===selectedId));
  },[pulse,hero,foes,selectedId,movement,mode]);
  const click=(event)=>{const box=event.currentTarget.getBoundingClientRect();const x=Math.floor(((event.clientX-box.left)/box.width)*8);const y=Math.floor(((event.clientY-box.top)/box.height)*6);const value=terrain[y]?.[x];if(value===undefined)return;onCell({x,y,blocked:value===1,highGround:value===3,terrain:value});};
  return <canvas ref={ref} width="464" height="348" onClick={click} aria-label="可交互战术棋盘" />;
}
