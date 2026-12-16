# Run from the repository root with Playwright installed. Controller input is synthetic.
from playwright.sync_api import sync_playwright
import http.server,threading,os
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),Quiet)
threading.Thread(target=s.serve_forever,daemon=True).start()
with sync_playwright() as p:
 opts={'executable_path':os.environ['RR_CHROMIUM']} if 'RR_CHROMIUM' in os.environ else {'channel':'chrome'}
 b=p.chromium.launch(**opts);page=b.new_page()
 base=f'http://127.0.0.1:{s.server_port}/'
 page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort());page.goto(base+'index.html')
 data=page.evaluate("""async()=>{
 const {Controls}=await import('/src/game/input.js');const {createUI}=await import('/src/game/ui.js');
 const pad={id:'testing',index:0,connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0,pressed:false}))};
 Object.defineProperty(navigator,'getGamepads',{value:()=>[pad]});
 const controls=new Controls(),car={spec:{engine:'F',drive:'RWD'}},settings=controls.settings;
 const ui=createUI({controls,settings,car,engines:{},cars:{},history:()=>[],curCode:()=>'FR',isStarted:()=>true,applySettings:()=>{},onMenu:v=>controls.menuOpen=v});
 ui.show('pause');ui.show('settings');document.querySelector('#setTabs [data-tab=bind]').click();
 const poll=()=>{controls.poll();ui.pollPad()};
 document.querySelector('[data-bp=camera]').click();poll();
 pad.buttons[1].pressed=true;poll();
 const first=[ui.current(),controls.B.pad.camera[0].i];
 pad.buttons[1].pressed=false;poll();pad.buttons[1].pressed=true;poll();
 return [first,ui.current()];
 }""")
 print(data)
 assert data==[['settings',1],'pause'], data
 b.close()
s.shutdown()
