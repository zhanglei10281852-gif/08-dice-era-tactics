import { useState } from "react";
import { applyDamage, armorClass, attack, heal, manhattanDistance, counterattackDamage } from "./engine/combat.mjs";
import { beginTurn, endTurn, spend } from "./engine/turn.mjs";
import { Battlefield } from "./Battlefield.jsx";

const heroSeed = { id:"hero", name:"艾拉", hp:28, maxHp:32, dexterity:16, armor:3, cover:0, attackBonus:5, highGround:true, x:1, y:4, label:"艾" };
const foeSeeds = [
  { id:"warden", name:"灰誓卫士", hp:24, maxHp:24, dexterity:12, armor:4, cover:2, x:6, y:1, label:"卫" },
  { id:"scout", name:"裂谷斥候", hp:14, maxHp:14, dexterity:14, armor:2, cover:0, x:5, y:3, label:"斥" },
];

export function App(){
  const [hero,setHero]=useState(heroSeed); const [foes,setFoes]=useState(foeSeeds); const [selectedId,setSelectedId]=useState("warden");
  const [turn,setTurn]=useState(()=>beginTurn("hero")); const [round,setRound]=useState(3); const [mode,setMode]=useState("target");
  const [log,setLog]=useState(["艾拉取得高地优势，攻击获得 +2 加值","灰誓卫士位于半掩体后方"]); const [pulse,setPulse]=useState(0); const [last,setLast]=useState({total:17,damage:8,hit:true,die:12});
  const selected=foes.find((foe)=>foe.id===selectedId) || foes.find((foe)=>foe.hp>0);
  const appendLog=(message)=>setLog((items)=>[message,...items].slice(0,8));
  const strike=()=>{
    if(!selected || selected.hp<=0) return appendLog("当前没有可攻击的目标");
    try{
      const nextTurn=spend(turn,"action"); const result=attack(hero,selected);
      setTurn(nextTurn); setLast({total:result.attackTotal,damage:result.damage,hit:result.hit,die:result.die.total});
      setFoes((items)=>items.map((foe)=>foe.id===selected.id?applyDamage(foe,result.damage):foe));
      appendLog(`${hero.name}${result.hit?"命中":"未命中"}${selected.name}：D20=${result.die.total}，总值 ${result.attackTotal}${result.hit?`，造成 ${result.damage} 点伤害`:""}${result.critical?"，触发重击":""}`);
      setPulse(5); setTimeout(()=>setPulse(0),180);
    }catch{appendLog("本回合的行动资源已经用完");}
  };
  const useItem=()=>{
    try{const nextTurn=spend(turn,"bonusAction");const healedHero=heal(hero,5);const recovered=healedHero.hp-hero.hp;setTurn(nextTurn);setHero(healedHero);appendLog(recovered?`艾拉使用绷带，恢复 ${recovered} 点生命值`:"艾拉生命值已满，绷带没有产生效果");}catch{appendLog("本回合的附赠动作已经用完");}
  };
  const handleCell=(cell)=>{
    const foe=foes.find((item)=>item.x===cell.x&&item.y===cell.y&&item.hp>0);
    if(foe){setSelectedId(foe.id);setMode("target");appendLog(`已将 ${foe.name} 设为当前目标`);return;}
    if(mode!=="move") return;
    const distance=manhattanDistance(hero,cell);
    if(cell.blocked||distance===0) return appendLog("该位置无法进入");
    try{const nextTurn=spend(turn,"movement",distance);setTurn(nextTurn);setHero((item)=>({...item,x:cell.x,y:cell.y,highGround:cell.highGround}));setMode("target");appendLog(`艾拉移动 ${distance} 格${cell.highGround?"并占据高地":""}`);}catch{appendLog("剩余移动力不足");}
  };
  const finishRound=()=>{
    endTurn(turn); const attackers=foes.filter((foe)=>foe.hp>0).length; const damage=counterattackDamage(attackers);
    setHero((item)=>applyDamage(item,damage)); setRound((value)=>value+1); setTurn(beginTurn("hero")); setMode("target");
    appendLog(damage?`敌方完成反击，艾拉受到 ${damage} 点伤害；新回合开始`:"战场已肃清，新回合开始");
  };
  return <main className="game-shell"><header className="game-bar"><div className="game-title"><span>D20</span><div><h1>骰子纪元</h1><p>灰烬山口遭遇战</p></div></div><div className="objective"><span>战斗目标</span><strong>{foes.some((foe)=>foe.hp>0)?"击败灰誓守军":"战场已肃清"}</strong></div><div className="round">第 <b>{round}</b> 回合<small>玩家行动阶段</small></div></header>
    <section className="battle-shell"><aside className="party-panel"><p>队伍状态</p><div className="portrait">艾</div><h2>{hero.name}</h2><div className="hp"><span style={{width:`${hero.hp/hero.maxHp*100}%`}}/></div><small>{hero.hp} / {hero.maxHp} 生命值</small><dl><dt>行动</dt><dd>{turn.action}</dd><dt>附赠动作</dt><dd>{turn.bonusAction}</dd><dt>移动力</dt><dd>{turn.movement} 格</dd><dt>地形</dt><dd>{hero.highGround?"高地":"平地"}</dd></dl><button className={mode==="move"?"move active":"move"} onClick={()=>setMode((value)=>value==="move"?"target":"move")}>⌖ <span>{mode==="move"?"选择落点":"准备移动"}</span></button></aside>
      <section className="field"><div className="board-wrap"><Battlefield pulse={pulse} hero={hero} foes={foes} selectedId={selectedId} movement={turn.movement} mode={mode} onCell={handleCell}/><div className="dice"><span>D20</span><b>{last.die}</b><small>{last.hit?`总值 ${last.total} · ${last.damage} 伤害`:"攻击落空"}</small></div></div><nav className="actions"><button onClick={strike} disabled={!turn.action||!selected}><b>⚔</b><span>攻击</span><small>消耗行动</small></button><button onClick={()=>setMode("move")} disabled={!turn.movement}><b>⌖</b><span>移动</span><small>{turn.movement} 格可用</small></button><button onClick={useItem} disabled={!turn.bonusAction}><b>＋</b><span>使用绷带</span><small>消耗附赠动作</small></button><button className="end" onClick={finishRound}><b>→</b><span>结束回合</span><small>敌方将反击</small></button></nav></section>
      <aside className="log-panel"><p>战斗纪事</p><div className="target-card"><small>当前目标</small><h2>{selected?.name||"无"}</h2>{selected&&<><div className="target-hp"><span style={{width:`${selected.hp/selected.maxHp*100}%`}}/></div><p>{selected.hp} / {selected.maxHp} 生命值 · 护甲等级 {armorClass(selected)}</p></>}</div><div className="log-list">{log.map((item,index)=><div key={`${item}-${index}`}><span>{round}.{String(log.length-index).padStart(2,"0")}</span><p>{item}</p></div>)}</div></aside></section>
  </main>;
}
