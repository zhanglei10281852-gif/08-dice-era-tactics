import { useState } from "react";
import { performAttack, performHeal, performCell, finishRound, selectedFoe, armorClass, beginTurn } from "./engine/session.mjs";
import { Battlefield } from "./Battlefield.jsx";

const heroSeed = { id:"hero", name:"艾拉", hp:28, maxHp:32, dexterity:16, armor:3, cover:0, attackBonus:5, highGround:true, x:1, y:4, label:"艾" };
const foeSeeds = [
  { id:"warden", name:"灰誓卫士", hp:24, maxHp:24, dexterity:12, armor:4, cover:2, x:6, y:1, label:"卫" },
  { id:"scout", name:"裂谷斥候", hp:14, maxHp:14, dexterity:14, armor:2, cover:0, x:5, y:3, label:"斥" },
];

const initialState = {
  hero: heroSeed,
  foes: foeSeeds,
  selectedId: "warden",
  turn: beginTurn("hero"),
  round: 3,
  mode: "target",
  log: ["艾拉取得高地优势，攻击获得 +2 加值","灰誓卫士位于半掩体后方"],
  last: { total:17, damage:8, hit:true, die:12 },
};

export function App(){
  const [state,setState]=useState(initialState); const [pulse,setPulse]=useState(0);
  const { hero, foes, selectedId, turn, round, mode, log, last } = state;
  const selected=selectedFoe(state);
  const strike=()=>{ setState((s)=>performAttack(s,Math.random)); setPulse(5); setTimeout(()=>setPulse(0),180); };
  const useItem=()=>setState((s)=>performHeal(s));
  const handleCell=(cell)=>setState((s)=>performCell(s,cell));
  const setMode=(next)=>setState((s)=>({...s,mode:typeof next==="function"?next(s.mode):next}));
  const endRound=()=>setState((s)=>finishRound(s));
  return <main className="game-shell"><header className="game-bar"><div className="game-title"><span>D20</span><div><h1>骰子纪元</h1><p>灰烬山口遭遇战</p></div></div><div className="objective"><span>战斗目标</span><strong>{foes.some((foe)=>foe.hp>0)?"击败灰誓守军":"战场已肃清"}</strong></div><div className="round">第 <b>{round}</b> 回合<small>玩家行动阶段</small></div></header>
    <section className="battle-shell"><aside className="party-panel"><p>队伍状态</p><div className="portrait">艾</div><h2>{hero.name}</h2><div className="hp"><span style={{width:`${hero.hp/hero.maxHp*100}%`}}/></div><small>{hero.hp} / {hero.maxHp} 生命值</small><dl><dt>行动</dt><dd>{turn.action}</dd><dt>附赠动作</dt><dd>{turn.bonusAction}</dd><dt>移动力</dt><dd>{turn.movement} 格</dd><dt>地形</dt><dd>{hero.highGround?"高地":"平地"}</dd></dl><button className={mode==="move"?"move active":"move"} onClick={()=>setMode((value)=>value==="move"?"target":"move")}>⌖ <span>{mode==="move"?"选择落点":"准备移动"}</span></button></aside>
      <section className="field"><div className="board-wrap"><Battlefield pulse={pulse} hero={hero} foes={foes} selectedId={selectedId} movement={turn.movement} mode={mode} onCell={handleCell}/><div className="dice"><span>D20</span><b>{last.die}</b><small>{last.hit?`总值 ${last.total} · ${last.damage} 伤害`:"攻击落空"}</small></div></div><nav className="actions"><button onClick={strike} disabled={!turn.action||!selected}><b>⚔</b><span>攻击</span><small>消耗行动</small></button><button onClick={()=>setMode("move")} disabled={!turn.movement}><b>⌖</b><span>移动</span><small>{turn.movement} 格可用</small></button><button onClick={useItem} disabled={!turn.bonusAction}><b>＋</b><span>使用绷带</span><small>消耗附赠动作</small></button><button className="end" onClick={endRound}><b>→</b><span>结束回合</span><small>敌方将反击</small></button></nav></section>
      <aside className="log-panel"><p>战斗纪事</p><div className="target-card"><small>当前目标</small><h2>{selected?.name||"无"}</h2>{selected&&<><div className="target-hp"><span style={{width:`${selected.hp/selected.maxHp*100}%`}}/></div><p>{selected.hp} / {selected.maxHp} 生命值 · 护甲等级 {armorClass(selected)}</p></>}</div><div className="log-list">{log.map((item,index)=><div key={`${item}-${index}`}><span>{round}.{String(log.length-index).padStart(2,"0")}</span><p>{item}</p></div>)}</div></aside></section>
  </main>;
}
