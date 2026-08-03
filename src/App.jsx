import { useState } from "react";
import { armorClass } from "./engine/combat.mjs";
import { createInitialBattle, finishRound, moveHero, selectTarget, strike as strikeAction, useBandage } from "./interactions.mjs";
import { Battlefield } from "./Battlefield.jsx";

export function App(){
  const [battle,setBattle]=useState(createInitialBattle); const [pulse,setPulse]=useState(0);
  const {hero,foes,selectedId,turn,round,mode,log,last}=battle;
  const selected=selectTarget(battle);
  const setMode=(value)=>setBattle((current)=>({...current,mode:typeof value==="function"?value(current.mode):value}));
  const strike=()=>{const next=strikeAction(battle);if(next.last!==battle.last){setPulse(5);setTimeout(()=>setPulse(0),180);}setBattle(next);};
  const useItem=()=>setBattle((current)=>useBandage(current));
  const handleCell=(cell)=>setBattle((current)=>moveHero(current,cell));
  const finish=()=>setBattle((current)=>finishRound(current));
  return <main className="game-shell"><header className="game-bar"><div className="game-title"><span>D20</span><div><h1>骰子纪元</h1><p>灰烬山口遭遇战</p></div></div><div className="objective"><span>战斗目标</span><strong>{foes.some((foe)=>foe.hp>0)?"击败灰誓守军":"战场已肃清"}</strong></div><div className="round">第 <b>{round}</b> 回合<small>玩家行动阶段</small></div></header>
    <section className="battle-shell"><aside className="party-panel"><p>队伍状态</p><div className="portrait">艾</div><h2>{hero.name}</h2><div className="hp"><span style={{width:`${hero.hp/hero.maxHp*100}%`}}/></div><small>{hero.hp} / {hero.maxHp} 生命值</small><dl><dt>行动</dt><dd>{turn.action}</dd><dt>附赠动作</dt><dd>{turn.bonusAction}</dd><dt>移动力</dt><dd>{turn.movement} 格</dd><dt>地形</dt><dd>{hero.highGround?"高地":"平地"}</dd></dl><button className={mode==="move"?"move active":"move"} onClick={()=>setMode((value)=>value==="move"?"target":"move")}>⌖ <span>{mode==="move"?"选择落点":"准备移动"}</span></button></aside>
      <section className="field"><div className="board-wrap"><Battlefield pulse={pulse} hero={hero} foes={foes} selectedId={selectedId} movement={turn.movement} mode={mode} onCell={handleCell}/><div className="dice"><span>D20</span><b>{last.die}</b><small>{last.hit?`总值 ${last.total} · ${last.damage} 伤害`:"攻击落空"}</small></div></div><nav className="actions"><button onClick={strike} disabled={!turn.action||!selected}><b>⚔</b><span>攻击</span><small>消耗行动</small></button><button onClick={()=>setMode("move")} disabled={!turn.movement}><b>⌖</b><span>移动</span><small>{turn.movement} 格可用</small></button><button onClick={useItem} disabled={!turn.bonusAction}><b>＋</b><span>使用绷带</span><small>消耗附赠动作</small></button><button className="end" onClick={finish}><b>→</b><span>结束回合</span><small>敌方将反击</small></button></nav></section>
      <aside className="log-panel"><p>战斗纪事</p><div className="target-card"><small>当前目标</small><h2>{selected?.name||"无"}</h2>{selected&&<><div className="target-hp"><span style={{width:`${selected.hp/selected.maxHp*100}%`}}/></div><p>{selected.hp} / {selected.maxHp} 生命值 · 护甲等级 {armorClass(selected)}</p></>}</div><div className="log-list">{log.map((item,index)=><div key={`${item}-${index}`}><span>{round}.{String(log.length-index).padStart(2,"0")}</span><p>{item}</p></div>)}</div></aside></section>
  </main>;
}
