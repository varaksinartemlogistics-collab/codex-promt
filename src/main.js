import {view} from './view'
import {clock,date} from './clock'
import * as T from 'three'
const v=view(document.querySelector('#map'))
v.scene.add(new T.GridHelper(180,36,0x405e60,0x729380))
let tick=0,speed=1,last=performance.now()
const advance=clock(()=>tick++)
const ui=document.querySelector('#ui')
ui.style.cssText='position:fixed;top:20px;left:20px;background:#102234;color:white;padding:16px;font:18px sans-serif;border-radius:12px'
ui.innerHTML='Transport Empire · <span></span> <button id="pause">Пауза</button>'
ui.querySelector('button').onclick=()=>speed=speed?0:1
function frame(now){
 const dt=(now-last)/1000;last=now
 advance(dt,speed)
 ui.querySelector('span').textContent=date(tick)
 v.draw(dt);requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
