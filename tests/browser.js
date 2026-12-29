import {chromium} from 'playwright'
import {preview} from 'vite'
import {existsSync} from 'node:fs'
import assert from 'node:assert/strict'
const server=await preview({preview:{host:'127.0.0.1',port:0}})
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM || (existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--enable-unsafe-swiftshader']})
 const page=await browser.newPage({viewport:{width:1440,height:900}})
 const errors=[]
 page.on('pageerror',e=>{errors.push(e.message);console.error(e)})
 page.on('console',m=>{if(m.type()==='error')console.error(m.text())})
 await page.goto(server.resolvedUrls.local[0])
 await page.locator('#pause').dispatchEvent("click")
 await page.screenshot({path:'artifacts/game.png'})
 await page.locator('[data-site="2"]').click();await page.locator('#info').getByText(/Кирпич/).waitFor()
 assert.deepEqual(errors,[])
 console.log('Chromium OK')
}finally{await browser?.close();server.httpServer.close()}
