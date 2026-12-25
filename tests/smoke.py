"""Run against preview.py. All accounts, tracks, catalog data and hardware are simulated."""
import os
import shutil
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright, expect

HOST='http://127.0.0.1:8765/'
CORS={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,content-type,Lrclib-Client,Lrclib-App-Id','Access-Control-Allow-Methods':'GET,POST,PUT,OPTIONS'}
calls=[]
errors=[]

def mock(route):
    req=route.request
    url=urlsplit(req.url)
    if url.hostname=='127.0.0.1':
        return route.continue_()
    calls.append((req.method,url.path))
    if req.method=='OPTIONS':
        return route.fulfill(status=204,headers=CORS)
    if url.path=='/authorize':
        query=parse_qs(url.query)
        assert query['show_dialog']==['true'] and query['code_challenge_method']==['S256']
        return route.fulfill(status=302,headers={'Location':HOST+'?state='+query['state'][0]+'&code=test'})
    if url.path=='/api/token':
        return route.fulfill(json=dict(access_token='fixture',refresh_token='fixture',expires_in=3600),headers=CORS)
    if url.hostname=='api.spotify.com':
        if req.method!='GET':
            return route.fulfill(status=204,headers=CORS)
        song=dict(name='Test Track',uri='spotify:track:sample',id='sample',artists=[dict(name='Test Artist')],duration_ms=150000,album=dict(images=[dict(url='lake.webp')]))
        if url.path.endswith('/queue'):
            return route.fulfill(json={'currently_playing':song,'queue':[dict(name='Queue Test',artists=[])]},headers=CORS)
        return route.fulfill(json=dict(item=song,is_playing=True,progress_ms=136000,device=dict(name='Test Speaker')),headers=CORS)
    if url.hostname=='lrclib.net':
        assert 'authorization' not in req.headers and 'RoomDial v1.0' in req.headers['lrclib-client']
        result=[dict(trackName='Test',artistName='Fixture',duration=150,hasWordSync=True,id=41),
                dict(trackName='Test',artistName='Fixture',duration=200,hasWordSync=True,id=42)]
        if url.path=='/api/get/42':
            result={'id':42,'syncedLyrics':'[00:00.00]<00:00.00>Fixture <00:00.50>42'}
        return route.fulfill(json=result,headers=CORS)
    errors.append(req.url)
    route.abort()

def lyrics(p):
    p.goto(HOST)
    p.click('#settings')
    p.click('#addListener')
    p.fill('#nickname','Test')
    p.fill('#client','1'*32)
    p.click('#login')
    expect(p.locator('#up')).to_contain_text('Queue Test',timeout=15000)
    assert p.inner_text('#title')=='Test Track'
    p.click('#play')
    p.wait_for_timeout(450)
    assert ('PUT','/v1/me/player/pause') in calls
    p.click('#settings')
    p.click('[data-pane=text]')
    assert not p.is_checked('#catalog')
    p.set_input_files('#lrcFiles',[
        dict(name='Test Artist - Test Track.lrc',mimeType='text/plain',buffer=b'[00:00.00]Test 1\n[02:15.00]<02:15.00>Test <02:16.00>2\n[02:22.00]\n'),
        dict(name='invalid.lrc',mimeType='text/plain',buffer=b'invalid'),
        dict(name='oversize.lrc',mimeType='text/plain',buffer=b'0'*262145)])
    expect(p.locator('#lrcStatus')).to_contain_text('1 imported, 2 skipped')
    p.click('#close')
    p.evaluate('clearTimeout(timer)')
    for small in (True,False):
        p.evaluate('(m)=>{minimal=m;applyMinimal();update(item,false,136100);renderLyrics(136100)}',small)
        expect(p.locator('#lyrics .active .ch')).to_have_count(5)
        p.evaluate('update(item,false,149000);renderLyrics(149000)')
        expect(p.locator('#lyrics .active .note')).to_have_count(1)
        p.evaluate('update(item,false,1000);renderLyrics(1000)')
        expect(p.locator('#lyrics .active.sweep')).to_have_text('Test 1')
    p.set_input_files('#lrcFiles',dict(name='fixture.lyricsfile.yaml',mimeType='text/plain',buffer=b'''metadata: {artist: Test Artist, title: Test Track}
lines:
  - text: Sample text
    start_ms: 0
    end_ms: 2000
    words:
      - {text: "Sample ", start_ms: 0}
      - {text: text, start_ms: 1000}
'''))
    expect(p.locator('#lyrics .active .word')).to_have_count(2)
    assert p.evaluate("""()=>{
      const rows=parseTtml('<tt xmlns="http://www.w3.org/ns/ttml"><body><p begin="0:01.000" end="0:05.000"><span begin="0:01.000">Test</span> <span begin="0:02.000">2</span></p></body></tt>');
      return rows[0].timed && rows[0].words[1].start===2000 && rows[0].words[0].text==='Test ';
    }""")
    assert not any('/api/v2' in path for method,path in calls)
    assert p.evaluate("""async()=>{
      const song={name:'Test',artists:[{name:'Fixture'}],duration_ms:200000,id:'ID'};
      $('catalog').checked=true;
      await warmSong(song);
      const hit=await cachedFile('track:ID');
      await warmSong({...song,id:'miss',duration_ms:120000});
      const neg=await cachedMiss('track:miss');
      $('catalog').checked=false;
      return hit?.name==='42.lrc' && neg.expiresAt-neg.time===604800000 && !readyLyrics(song).length;
    }""")
    print('PASS  Spotify, controls, Up Next, imports, animations, catalog filters and miss expiry')
    p.evaluate("""async()=>{
      store.folderOn='1'; $('preview').checked=false;
      let reads=0, checks=0;
      const track=id=>({id,uri:'spotify:track:'+id,name:id,artists:[{name:'Demo'}],duration_ms:180000});
      let playingId='alpha',queued='beta',pos=1000;
      folderHandle={queryPermission:async()=>'granted',async *entries(){
        for(const id of ['alpha','beta','gamma'])yield ['Demo - '+id+'.lrc',{kind:'file',async getFile(){
          reads++;return new File(['[00:00.00]'+id],id+'.lrc')
        }}]
      }};
      api=async path=>path==='/queue'?(checks++,{queue:[track(queued)],currently_playing:track(playingId)}):{item:track(playingId),progress_ms:pos,is_playing:true};
      const cycle=async()=>{await poll();clearTimeout(timer);await Promise.all([...inFlight.values()]);renderLyrics(pos)};
      await cycle();await cycle();
      if(checks!==1||reads!==2||!memory.has('track:beta'))throw Error('early '+checks+' '+reads);
      queued='gamma';pos=161000;await cycle();
      if(checks!==2||reads!==3||!memory.has('track:gamma'))throw Error('refresh');
      playingId='gamma';pos=1000;await cycle();
      if(reads!==3||currentCue.words[0].text!=='gamma')throw Error('handoff');
      memory.clear();folderHandle=null;await warmSong(track('gamma'));
      if(!memory.has('track:gamma'))throw Error('offline cache');
      uiDemo();
    }""")
    p.reload()
    assert p.evaluate("async()=>!!(await cachedFile('track:beta'))")
    assert p.evaluate("""async()=>{await resetCache();return !(await cachedFile('track:beta'))&&localRows({name:'Test Track',artists:[{name:'Test Artist'}]}).length>0}""")
    print('PASS  Folder lookup, queue change, handoff, offline reuse, persistence, clearing')

def screens(p):
    p.goto(HOST)
    def swipe(x,y,u,v):
        p.mouse.move(x,y)
        p.mouse.down()
        p.mouse.move(u,v,steps=6)
        p.mouse.up()
        p.wait_for_timeout(550)
    p.click('#minimal')
    p.click('#sleeve')
    p.click('#exitMinimal')
    swipe(550,180,550,15)
    expect(p.locator('#lights:not([aria-hidden]) #room')).to_have_text('Living Room')
    swipe(580,115,320,115)
    expect(p.locator('#lights:not([aria-hidden]) #room')).to_have_text('Bedroom')
    p.click('#backroom')
    expect(p.locator('#lights:not([aria-hidden]) #room')).to_have_text('Living Room')
    p.wait_for_timeout(450)
    p.click('#backroom')
    expect(p.locator('#lights:not([aria-hidden]) #room')).to_have_text('Downstairs')
    p.wait_for_timeout(450)
    p.click('#lights button[aria-label*="ettings"]')
    p.click('summary')
    p.get_by_label('Downstairs').uncheck()
    p.click('[data-pane=display]')
    p.select_option('#home','lights')
    p.reload()
    expect(p.locator('#lights:not([aria-hidden]) #room')).to_have_text('Living Room')
    p.click('#backroom')
    expect(p.locator('#lights:not([aria-hidden]) #room')).to_have_text('Kitchen')
    print('PASS  Minimalist mode, vertical & horizontal navigation, rooms, zones and startup settings')

def profiles(t):
    import urllib.parse as url
    host=HOST
    t.route('https://api.spotify.com/**',lambda r:r.fulfill(status=204,headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization'}))
    def auth(r):
     q=url.parse_qs(url.urlparse(r.request.url).query)
     assert q['show_dialog']==['true']
     r.fulfill(status=302,headers={'Location':host+'?state='+q['state'][0]+'&code='+name})
    def token(r):
     body=url.parse_qs(r.request.post_data)
     identity=body.get('code',body.get('refresh_token'))[0]
     r.fulfill(json={'access_token':identity+'-token','refresh_token':identity,'expires_in':3600},headers={'Access-Control-Allow-Origin':'*'})
    t.route('https://accounts.spotify.com/authorize**',auth)
    t.route('https://accounts.spotify.com/api/token',token)
    t.goto(host)
    t.evaluate("Object.assign(localStorage,{client:'a'.repeat(32),refresh:'Alex',live:'1'})")
    t.reload();t.click('#settings');t.click('.listener button:last-child')
    t.fill('#nickname','Alex');t.click('#rename')
    for name,key in [('Morgan','b'),('Sam','b')]:
     t.click('#addListener');t.fill('#nickname',name);t.fill('#client',key*32);t.click('#login')
     t.get_by_text('Spotify · '+name,exact=True).first.wait_for()
     t.click('#settings')
    t.click('text=Alex');t.reload();t.wait_for_timeout(200)
    assert t.evaluate("sp.access==='Alex-token' && sp.client==='a'.repeat(32)")
    t.click('#settings');t.click('text=Morgan');assert t.evaluate("sp.access==='Morgan-token'")
    t.click('#settings');t.evaluate("document.querySelector('#toast').hidden=true")
    t.get_by_label('Edit Sam').click();t.click('#remove');t.click('#remove')
    assert t.evaluate("accounts.length===2 && sp.name==='Morgan'")
    t.get_by_label('Edit Morgan').click();t.click('#remove');t.click('#remove')
    assert t.evaluate("!live&&accounts.length===1")
    t.get_by_label("Edit Alex").click();name="Alex";t.fill("#client","c"*32);t.click("#login");t.wait_for_timeout(550)
    assert t.evaluate("sp.client==='c'.repeat(32) && accounts.length===1")
    print("PASS  profiles")

def camera(t):
    t.add_init_script('''window.tracksSeen=[];window.calls=0;
    const get=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia=async options=>{
      calls++;const s=await get(options);tracksSeen.push(...s.getTracks());
      if(window.late)await new Promise(r=>setTimeout(r,900));return s
    }''')
    t.goto(HOST)
    def swipe(y,end):
     t.mouse.move(550,y);t.mouse.down();t.mouse.move(550,end,steps=6);t.mouse.up();t.wait_for_timeout(430)
    def inactive():
     assert t.evaluate("tracksSeen.every(x=>x.readyState==='ended') && photo.width===0")
    swipe(170,15);assert t.is_visible('#lights')
    swipe(200,174);assert t.evaluate('calls')==0
    swipe(180,20);t.wait_for_selector('#hud')
    with t.expect_download() as dl:t.click('#shutter')
    assert dl.value.failure() is None and dl.value.path().read_bytes().startswith(b'\xff\xd8')
    swipe(250,80);inactive();assert t.is_visible('#sleeve')
    t.click('#settings');t.click('#openCam');t.wait_for_selector('#hud')
    t.click('#timerCam');t.click('#shutter');t.evaluate('pauseSelfie()');inactive()
    t.click('#retryCam');t.wait_for_selector('#hud');t.click('#leaveCam');inactive()
    t.evaluate("window.late=true");t.click('#settings');t.click('#openCam');t.wait_for_timeout(120);t.click('#leaveCam')
    t.wait_for_timeout(1150);inactive()
    print("PASS  camera")

def bridge(t):
    t.add_init_script("""localStorage.home='lights';window.jobs=[];
    window.Hue={address:()=>'192.168.0.2',run:(op,v,p)=>{
    if(op==='read')setTimeout(()=>hueReply('',{groups:{1:{name:'Test',type:'Room',action:{bri:2},state:{any_on:false}}},scenes:{A:{name:'Relax',group:'1'}},catalog:[{id:'12345678-1234-1234-1234-123456789abc',id_v1:'/scenes/A',actions:[{action:{dimming:{brightness:75},color:{xy:{x:.22,y:.3}}}}]}]}),35);
    else jobs.push(JSON.parse(p));
    }}""")
    t.goto(HOST)
    t.wait_for_timeout(180)
    t.click('#choose');t.click('text=Relax')
    def state():return t.evaluate('[pstate.textContent,percent.textContent,jobs.at(-1)]')
    def reply(error=''):t.evaluate('(e)=>hueReply(e,{})',error)
    def level(n): t.locator('#level').fill(str(n))
    assert state()[0:2]==['ON','75%'] and state()[2]['dynamic']
    reply();level(43);assert state()[1]=='43%' and state()[2]['dynamic']
    level(69);reply();assert state()[1]=='69%' and state()[2]['bri']==175
    reply();t.wait_for_timeout(1350);assert state()[1]=='69%'
    level(50);reply('Failure');assert state()[1]=='69%'
    t.click('#power');assert state()[0]=='OFF' and state()[2]=={'on':False}
    reply();t.click('#power');assert state()[1]=='75%' and state()[2]['dynamic'] and 'bri' not in state()[2]
    reply();t.reload();t.wait_for_timeout(200);t.click('#power');assert state()[1]=='75%' and state()[2]['scene']=='A'
    print("PASS  bridge")

def cloud(t):
    t.add_init_script("""window.Hue={address:()=>''};
    let linked=false,on=true;window.cmd={};
    const reply=(e,d)=>setTimeout(()=>cloudReply(e,d),20);
    const read=()=>reply('',{groups:{1:{type:'Room',name:'Office',state:{any_on:on},action:{bri:150}}},scenes:{A:{name:'Reading',group:'1'}}});
    window.HueCloud={connected:()=>linked,login:()=>{linked=true;read()},run:(op,v,p)=>{
    if(op==='read')read();else if(op==='forget'){linked=false;reply('',{})}
    else{cmd=JSON.parse(p);if('on' in cmd)on=cmd.on;reply('',{})}}}""")
    t.goto(HOST)
    t.click('#settings');t.click('[data-pane=hue]');t.select_option('#mode','cloud');t.click('#signin')
    t.wait_for_selector('#disconnect'); t.click('#switchpage')
    t.wait_for_timeout(750);assert t.evaluate("room.textContent==='Office'");t.click('#power')
    t.wait_for_timeout(750);assert t.evaluate("pstate.textContent==='OFF'")
    t.click('#choose');t.click('text=Reading');t.wait_for_timeout(750);assert t.evaluate("cmd.scene==='A'")
    t.wait_for_timeout(120);t.locator('#level').fill('90');t.wait_for_timeout(750);assert t.evaluate('cmd.bri===229')
    t.click('#options');t.click('#disconnect');t.wait_for_selector('#disconnect',state='hidden')
    t.select_option('#mode','local');assert t.is_visible('#ip')
    print("PASS  cloud")

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or shutil.which('chromium'),
        args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
    for test in (lyrics,screens,profiles,bridge,cloud,camera):
        page=browser.new_page(viewport={'width':800,'height':360})
        page.set_default_timeout(15000)
        page.route('**/*',mock)
        page.on('pageerror',lambda e:errors.append(str(e)))
        test(page)
        page.context.close()
        assert not errors,errors
    browser.close()
