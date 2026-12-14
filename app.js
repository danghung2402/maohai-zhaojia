const clockNode=document.getElementById('taipeiClock')
const taipeiFormat=new Intl.DateTimeFormat('zh-TW',{
 timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',
 hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
})
function tickTaipei(now=new Date()){
 const parts=Object.fromEntries(taipeiFormat.formatToParts(now).map(p=>[p.type,p.value]))
 const {year,month,day,weekday,hour,minute,second}=parts
 const hms=[hour,minute,second].join(':')
 clockNode.dateTime=[year,month,day].join('-')+'T'+hms+'+08:00'
 clockNode.textContent=[year,month,day].join('/')+'（'+weekday+'） '+hms
}
tickTaipei()
setInterval(tickTaipei,1000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)tickTaipei()})

const $=s=>document.querySelector(s), form=$('form'), cards=$('#cards'), order=$('#order'), modal=$('dialog')
const icons={
 heart:'M12 21 3 12C-3 4 7 0 12 7C17 0 27 4 21 12Z',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
 city:'M20 10Q20 15 12 22Q4 15 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 sex:'M14 14a5 5 0 1 1-10 0 5 5 0 1 1 10 0M13 10l7-7m-6 0h6v6',
 age:'M3 21v-9q0-2 2-2h14q2 0 2 2v9ZM3 15q3 3 6 0 3 3 6 0 3 3 6 0M7 10V6m5 4V6m5 4V6M12 2v1',
 size:'M2 16 16 2l6 6-14 14ZM6 12l3 3m1-7 2 2m2-6 3 3',
 reset:'M3 4v6h6M3 10a9 9 0 1 1 1 7',
 sort:'M7 3v18m-4-4 4 4 4-4M17 21V3m-4 4 4-4 4 4'}
function icon(k){return '<svg aria-hidden="true" viewBox="0 0 24 24">'+(k==='paw'?'<g fill="currentColor"><ellipse cx="4" cy="10" rx="2.6" ry="3.6"/><ellipse cx="9" cy="5.5" rx="2.6" ry="3.8"/><ellipse cx="15.6" cy="5.5" rx="2.6" ry="3.8"/><ellipse cx="20.5" cy="10.2" rx="2.6" ry="3.6"/><path d="M4 18Q12 3 20 18Q22 24 14 22Q12 21 10 22Q2 24 4 18"/></g>':'<path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" d="'+icons[k]+'"/>')+'</svg>'}
document.querySelectorAll('[data-i]').forEach(i=>i.innerHTML=icon(i.dataset.i))
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const norm=s=>s.normalize('NFKC').replaceAll('臺','台').toLowerCase()
const dayMs=86400000
const taipeiDay=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'})
let today=taipeiDay()
function calendarDay(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null
 const time=Date.parse(value+'T00:00:00Z')
 return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value?time/dayMs:null
}
function waiting(p,asOf){
 const opened=calendarDay(p.start),now=calendarDay(asOf),created=calendarDay(p.created)
 if(opened===null||now===null||opened>now||p.start<'2000-01-01'||(created!==null&&created<=now&&created-opened>365))return null
 const year=Number(p.start.slice(0,4))+1
 let anniversary=year+p.start.slice(4)
 if(calendarDay(anniversary)===null)anniversary=year+'-02-28'
 return {days:now-opened,long:asOf>anniversary}
}
function byWait(a,b,longest){
 if(!!a.wait!==!!b.wait)return a.wait?-1:1
 const delta=a.wait?a.wait.days-b.wait.days:0
 return (longest?-delta:delta)||Number(!!b.photo)-Number(!!a.photo)||b.id-a.id
}
function waitText(p){
 if(!p.wait)return '<div class="wait unknown">開放日期待確認</div>'
 const msg=p.wait.days===0?'今天開放':'已等待 '+p.wait.days.toLocaleString('en-US')+' 天'
 return '<div class="wait">'+msg+(p.wait.long?'<b>超過一年</b>':'')+'</div>'
}
const areas={'臺北市':2,'新北市':3,'基隆市':4,'宜蘭縣':5,'桃園市':6,'新竹縣':7,'新竹市':8,'苗栗縣':9,'臺中市':10,'彰化縣':11,'南投縣':12,'雲林縣':13,'嘉義縣':14,'嘉義市':15,'臺南市':16,'高雄市':17,'屏東縣':18,'花蓮縣':19,'臺東縣':20,'澎湖縣':21,'金門縣':22,'連江縣':23}
const cityOf=p=>p.home.slice(0,3).replace('台','臺')
function startApp(snapshot,source){
// Keep partial results in this tab only. Never date the national backup from a city request.
const regional=new Map()
let request=null,cityStatus=''
function stopCity(){
 request?.abort()
 request=null
 cityStatus=''
}
async function updateCity(retry=false){
 stopCity()
 const city=form.elements.city.value
 if(!areas[city]){showFreshness();return}
 const controller=request=new AbortController()
 cityStatus='正在查詢'+city+'，'
 showFreshness()
 try{
  const data=await liveData(city,controller)
  if(request!==controller)return
  if(source==='全臺即時資料'&&snapshot.started>data.started){cityStatus='';showFreshness();return}
  regional.delete(city)
  regional.set(city,data)
  cityStatus=''
  refresh(snapshot,source)
 }catch{
  if(request!==controller)return
  cityStatus=city+'查詢失敗，'
  if(!retry)setTimeout(()=>{
   if(request===controller&&form.elements.city.value===city)updateCity(true)
  },60000)
  showFreshness()
 }
}
form.inert=false
let pets,homes,stamp,fetched
function applyData(){
const byId=new Map()
for(const p of snapshot.pets)if(!regional.has(cityOf(p)))byId.set(p.id,p)
for(const data of regional.values())for(const p of data.pets)byId.set(p.id,p)
pets=[...byId.values()].filter(p=>(!p.end||p.end>=today)&&(calendarDay(p.start)===null||p.start<=today))
for(const p of pets){
 p.wait=waiting(p,today)
 p.city=cityOf(p)
 p.breed||='未註明品種'
 p.key=norm([p.home,p.breed,p.color,p.code,p.id,p.kind].join(' '))
}

homes=[...new Map(pets.map(p=>[p.home,p])).values()].sort((a,b)=>a.city.localeCompare(b.city,'zh-TW'))
$('#total').textContent=num(pets.length)
stamp=snapshot.fetchedAt||snapshot.date+'T00:00+08:00'
fetched=stamp.slice(0,snapshot.fetchedAt?16:10).replaceAll('-','/').replace('T',' ')
$('#date').textContent=fetched+' 取得'
}
applyData()
const labels={M:'公',F:'母',N:'未知',CHILD:'幼年',ADULT:'成年',SMALL:'小型',MEDIUM:'中型',BIG:'大型',狗:'狗狗',貓:'貓咪'}
for(const [k,name,values] of [['city','縣市',Object.keys(areas).sort((a,b)=>a.localeCompare(b,'zh-TW'))],['kind','種類',['狗','貓']],['sex','性別',['M','F','N']],['age','年齡',['CHILD','ADULT']],['size','體型',['SMALL','MEDIUM','BIG']]]){
 $('.clear').insertAdjacentHTML('beforebegin','<label><i>'+icon(k==='kind'?'paw':k)+'</i><select aria-label="'+name+'" name="'+k+'"><option value="">'+name+'</option>'+[...values].map(v=>'<option value="'+esc(v)+'">'+esc(labels[v]||v)+'</option>').join('')+'</select></label>')
}
function num(n){return n.toLocaleString('en-US')}
function provenance(city){
 const local=regional.get(city)
 const time=local?.fetchedAt||stamp
 const label=local?city+'即時資料':source
 const when=local?time.slice(0,16).replaceAll('-','/').replace('T',' '):fetched
 return {label,when,old:Date.now()-Date.parse(time)>24*3600000}
}
function showFreshness(){
 const city=form.elements.city.value
 const {label,when,old}=provenance(city)
 const line=$('#freshness')
 const mixed=!city&&regional.size?'（部分縣市已另行更新）':''
 line.classList.toggle('stale',old||label.includes('備份')||cityStatus.includes('失敗'))
 const shown=cityStatus&&label.includes('備份')?label.split('，').pop():label
 line.textContent=cityStatus+(old?'資料可能已過期。':'')+shown+mixed+' · 資料取得時間 '+when+'（臺灣時間） · 認養狀態可能變動，出發前請先致電確認。'
}
showFreshness()
setInterval(showFreshness,60000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)showFreshness()})
let saved=new Set()
try{
 const current=localStorage.getItem('furFriends')
 if(current===null){
  const previous=JSON.parse(localStorage.getItem('maohai:favorites:v1')||'{}')
  saved=new Set(Object.keys(previous).filter(id=>/^\d+$/.test(id)))
  if(saved.size)localStorage.setItem('furFriends',JSON.stringify([...saved]))
 }else saved=new Set(JSON.parse(current))
}catch{}
let mode,results,limit,exactHome
const tags=p=>'<div class="tags"><span class="'+esc(p.sex)+'">'+({M:'♂ 公',F:'♀ 母'}[p.sex]||'未知')+'</span><span>'+({CHILD:'幼年',ADULT:'成年'}[p.age]||'年齡未知')+'</span><span>'+({SMALL:'小型',MEDIUM:'中型',BIG:'大型'}[p.size]||'體型未知')+'</span></div>'
const photo=p=>/^(https:\/\/www\.pet\.gov\.tw\/|photos\/)/.test(p.photo)?'<img src="'+esc(p.photo)+'" loading="lazy" alt="'+esc(p.color+p.breed)+'">':'尚無照片'
document.addEventListener('error',e=>{if(e.target.tagName==='IMG')e.target.replaceWith('照片暫時無法顯示')},true)
function phone(p){
 const tel=p.tel==='(03)9602350620'?'03-9602350 分機 620':p.tel
 const digits=tel.split(' ')[0].replace(/[^0-9]/g,'')
 const valid=/^0[0-9]{8,9}$/.test(digits)

 return {valid,tel,digits}
}
function contact(p){
 const {valid,tel,digits}=phone(p)
 return '<p>'+'地址　'+esc(p.address||'未提供')+'<br>電話　'+(valid?esc(tel):'原始電話不完整')+'</p><div class="actions">'+(valid?'<a href="tel:'+digits+'">撥打電話</a>':'<a target="_blank" rel="noopener" href="https://animal.moa.gov.tw/Frontend/PublicShelter">查官方名錄</a>')+'<a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(p.address||p.home)+'">開啟 Google 地圖</a></div>'
}

const visits=$('#visits'), groups=$('#groups'), copyVisits=$('#copyVisits')
const manualCopy=$('#manualCopy'), copyStatus=$('#copyStatus')
let visitMessage=''
$('#expandVisits').onclick=()=>{
 groups.hidden=!groups.hidden
 $('#expandVisits').setAttribute('aria-expanded',String(!groups.hidden))
}
function renderVisits(){
 visits.hidden=mode!=='saved'
 if(visits.hidden)return
 const selected=pets.filter(p=>saved.has(p.id)).sort((a,b)=>a.home.localeCompare(b.home,'zh-TW')||a.code.localeCompare(b.code))
 const cities=new Map()
 let stops=0
 for(const p of selected){
  if(!cities.has(p.city))cities.set(p.city,new Map())
  const shelters=cities.get(p.city)
  if(!shelters.has(p.home)){shelters.set(p.home,[]);stops++}
  shelters.get(p.home).push(p)
 }
 const count=cities.size+' 縣市 · '+stops+' 間 · '+selected.length+' 隻'
 $('#visitCount').textContent=selected.length?count:'尚無可探訪的收藏'
 copyVisits.disabled=!selected.length
 $('#visitReminder').hidden=!selected.length
 const lines=['🐾 全臺探訪清單',count]
 const missing=saved.size-selected.length
 const reminder=missing?'有 '+missing+' 隻收藏已不在目前名單中，未列入探訪清單。':''
 let html='<p>包含所有縣市的收藏，不受上方篩選影響。</p>'
 if(reminder)html+='<p>'+reminder+'</p>'
 if(!saved.size)html+='<p>點選毛孩卡片的愛心，就能把牠加入探訪清單。</p>'
 for(const [city,shelters] of cities){
  lines.push('','【'+city+'】')
  html+='<h3>'+esc(city)+'</h3><div class="stops">'
  for(const [name,list] of shelters){
   const p=list.find(x=>phone(x).valid)||list[0]
   const contactInfo=phone(p)
   lines.push(name,'地址　'+(p.address||'未提供'),'電話　'+(contactInfo.valid?contactInfo.tel:'請查官方名錄'))
   html+='<section class="stop"><h4>'+esc(name)+'</h4><ul>'
   for(const pet of list){
    const label=[pet.color,pet.breed].filter(Boolean).join(' ')
    const code='收容編號 '+pet.code+'（動物編號 '+pet.id+'）'
    lines.push('• '+label+'　'+code)
    html+='<li>'+esc(label)+'<small>'+esc(code)+'</small></li>'
   }
   lines.push('')
   html+='</ul>'+contact(p)+'</section>'
  }
  html+='</div>'
 }
 if(reminder)lines.push(reminder)
 lines.push($('#visitReminder').textContent)
 const message=lines.join('\n').replace(/\n{3,}/g,'\n\n')
 if(message!==visitMessage){
  visitMessage=message
  groups.innerHTML=html
  manualCopy.hidden=true
  manualCopy.value=''
  copyStatus.textContent=''
 }
}
copyVisits.onclick=async()=>{
 const text=visitMessage
 if(copyVisits.disabled)return
 let ok=false
 try{
  await navigator.clipboard.writeText(text)
  ok=true
 }catch{
  if(text!==visitMessage)return
  manualCopy.value=text
  manualCopy.hidden=false
  manualCopy.focus()
  manualCopy.select()
  try{ok=document.execCommand('copy')}catch{}
 }
 if(text!==visitMessage)return
 manualCopy.hidden=ok
 copyStatus.textContent=ok?'已複製全臺探訪清單，可以貼到 LINE 了。':'請長按下方文字全選並複製，或按 Ctrl+C。'
 if(ok)copyVisits.focus({preventScroll:true})
}
function card(p,i){
 if(mode==='homes')return '<article class="info"><h3>'+esc(p.home)+'</h3>'+contact(p)+'<button data-home="'+i+'" class="show">查看毛孩</button></article>'
 return '<article><div class="photo">'+photo(p)+'</div><button class="save" data-save="'+p.id+'" aria-label="收藏 '+esc(p.code)+'" aria-pressed="'+saved.has(p.id)+'">'+icon('heart')+'</button><div class="info"><button class="name" data-pet="'+i+'">'+esc(p.breed)+'</button>'+tags(p)+waitText(p)+'<div class="place">'+icon('city')+esc(p.home)+'</div></div></article>'
}
function more(){
 const start=limit
 limit+=16
 cards.insertAdjacentHTML('beforeend',results.slice(start,limit).map((p,i)=>card(p,start+i)).join(''))
 $('#more').hidden=limit>=results.length
}
function render(){
 renderVisits()
 let terms=norm($('input').value.trim()).split(/\s+/)
 const filters=[...new FormData(form)].filter(([k,v])=>v)
 results=(mode==='homes'?homes:pets).filter(p=>(!exactHome||p.home===exactHome)&&(mode!=='saved'||saved.has(p.id))&&filters.every(([k,v])=>p[k]===v)&&terms.every(t=>(mode==='homes'?norm(p.home+p.address):p.key).includes(t)))
 const longest=order.value==='longest'
 $('#waitNote').hidden=mode==='homes'||!longest
 if(mode!=='homes')results.sort((a,b)=>byWait(a,b,longest))
 $('#count').textContent='共 '+num(results.length)+(mode==='homes'?' 間':' 隻')
 cards.innerHTML=results.length?'':'<div class="empty">'+(mode==='saved'&&saved.size&&!pets.some(p=>saved.has(p.id))?'收藏的毛孩目前都不在開放名單中，請向收容所確認。':mode==='saved'&&!saved.size?'點選毛孩照片上的愛心，就能收藏在這台裝置。':'沒有符合條件的結果，試試其他關鍵字或重設篩選。')+'</div>'
 limit=0;more()
}
function page(home=''){
 mode=({ '#homes':'homes','#saved':'saved'})[location.hash]||'pets'
 document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.hash==='#'+mode))
 const list=mode==='homes'
 $('#title').textContent={pets:'待認養毛孩',homes:'收容所名單',saved:'我的收藏'}[mode]
 cards.className=list?'homes':''
 $('.sort').hidden=list
 form.querySelectorAll('select').forEach(s=>s.parentNode.hidden=list&&s.name!=='city')
 form.reset();exactHome=home;order.selectedIndex=0
 $('input').placeholder=list?'搜尋收容所名稱或地址':'搜尋毛色、品種、收容所名稱'
 $('input').value=home
 render()
 const legacyId=location.hash.match(/^#a=(\d+)$/)?.[1]
 const target=legacyId && pets.find(p=>p.id===legacyId)
 if(target && !document.querySelector('dialog').open)detail(target)
 window.scrollTo(0,0)
}

function toggleSaved(id){
 if(saved.has(id))saved.delete(id)
 else saved.add(id)
 try{
  localStorage.furFriends=JSON.stringify([...saved])
  $('#notice').textContent=''
 }catch{
  $('#notice').textContent='瀏覽器未允許儲存，收藏只能保留到此頁關閉。'
 }
 document.querySelectorAll('[data-save]').forEach(b=>{
  if(b.dataset.save===id)b.setAttribute('aria-pressed',saved.has(id))
 })
 if(mode==='saved'){
  const n=limit
  render()
  while(limit<n&&limit<results.length)more()
 }
}
window.addEventListener('storage',e=>{
 if(e.key!=='furFriends'&&e.key!==null)return
 try{saved=new Set(JSON.parse(e.newValue||'[]'))}catch{return}
 if(mode==='saved')render()
 document.querySelectorAll('[data-save]').forEach(b=>b.setAttribute('aria-pressed',saved.has(b.dataset.save)))
})
async function copyNumber(button,number){
 const status=button.parentElement.querySelector('output')
 try{
  await navigator.clipboard.writeText(number)
  status.textContent='已複製 '+number
 }catch{
  const range=document.createRange()
  range.selectNodeContents(button.previousElementSibling)
  const selection=window.getSelection()
  selection.removeAllRanges()
  selection.addRange(range)
  let copied=false
  try{copied=document.execCommand('copy')}catch{}
  status.textContent=copied?'已複製 '+number:'請長按編號或按 Ctrl+C 複製'
 }
}
function detail(p){
 const info=provenance(p.city)
 const confirm='請洽收容所確認'
 // A contradictory note is a reason to defer to the shelter, not a replacement diagnosis.
 const note=p.note.replace(/\s/g,'')
 const unclear=/(疑似|不確定|不詳|未知|待確認).{0,5}(絕育|結[紮扎])|(絕育|結[紮扎]).{0,5}(不確定|不詳|未知|待確認)/.test(note)
 const negative=/(未|尚未|沒有|未曾|未做|未完成|未施行)(絕育|結[紮扎])/.test(note)
 const positive=/(已|已經|完成|已完成)(絕育|結[紮扎])/.test(note)
 let fixed=confirm
 if(!unclear&&p.fixed==='T'&&!negative)fixed='已絕育（依登錄資料）'
 if(!unclear&&p.fixed==='F'&&!positive)fixed='未絕育（依登錄資料）'
 const start=p.wait?p.start.replaceAll('-','/'):'待確認'
 const field=(name,value)=>'<div><dt>'+name+'</dt><dd>'+esc(value||'未提供')+'</dd></div>'
 const identifier=(name,value)=>`<div class="identifier"><dt>${name}</dt><dd>${esc(value)}</dd><button aria-label="複製${name}">複製</button><output></output></div>`
 $('#content').innerHTML=`
  <div class="portrait">${photo(p)}</div>
  <div class="details">
   <div class="detailTitle"><h2 id="petTitle">${esc(p.breed)}</h2>
   <button class="favorite" data-save="${esc(p.id)}" aria-pressed="${saved.has(p.id)}">${icon('heart')} 收藏</button></div>
   ${tags(p)}${waitText(p)}
   <dl>${identifier('收容編號',p.code)}${identifier('動物編號',p.id)}
   ${field('毛色',p.color)}${field('是否絕育',fixed)}
   ${field('狂犬病疫苗',confirm)}${field('開放認養日期',start)}</dl>
   <section class="shelter"><h3>${esc(p.home)}</h3>
   ${p.place&&p.place!==p.home?'動物所在地　'+esc(p.place):''}
   ${contact(p)}</section>
   ${p.note?'<p class="note">收容所備註<br>'+esc(p.note)+'</p>':''}
   <small>${esc(info.label)}<br>資料取得時間　${info.when}（臺灣時間）<br>資料異動日　${esc(calendarDay(p.updated)!==null&&p.updated>='2000-01-01'&&p.updated<=today?p.updated:'未提供')}<br>出發前請用收容編號向收容所確認認養狀態。</small>
  </div>`
 $('#content .favorite').onclick=()=>{
  toggleSaved(p.id)
  if($('#notice').textContent)$('#content small').textContent=$('#notice').textContent
 }
 document.querySelectorAll('.identifier button').forEach(b=>b.onclick=()=>copyNumber(b,b.previousElementSibling.textContent))
 modal.showModal()
 modal.scrollTop=0
}
cards.onclick=e=>{
 const btn=e.target.closest('button')
 if(!btn)return
 const {save,pet,home}=btn.dataset
 if(save)toggleSaved(save)
 if(pet!=null)detail(results[pet])
 if(home!=null){history.pushState(null,'','#pets');page(results[home].home);form.scrollIntoView()}
}
$('#close').onclick=()=>modal.close()
modal.onclick=e=>{if(e.target===modal)modal.close()}
$('#more').onclick=more
order.onchange=render
form.oninput=e=>{if(e.target.type==='search')exactHome='';render()}
form.onsubmit=e=>e.preventDefault()
form.elements.city.onchange=()=>updateCity()
form.onreset=()=>{stopCity();exactHome='';setTimeout(()=>{render();showFreshness()})}
window.onhashchange=()=>page()
document.querySelectorAll('header a').forEach(a=>a.onclick=()=>{if(a.hash===location.hash)page()})
page()
const refresh=(updated,label)=>{
 source=label
 if(updated){
  // Discard only city overrides older than the start of a new nationwide request.
  if(updated!==snapshot&&updated.started){
   for(const [city,d] of regional)if(d.started<updated.started)regional.delete(city)
  }
  snapshot=updated
  applyData()
  const n=limit
  render()
  while(limit<n&&limit<results.length)more()
  if(modal.open){
   const id=$('#content .favorite').dataset.save
   const match=pets.find(p=>p.id===id)
   if(match)detail(match)
   else{
    modal.close()
    $('#notice').textContent='這隻毛孩已不在最新名單中，請向收容所確認。'
   }
  }
 }
 showFreshness()
}
function checkDay(){
 const now=taipeiDay()
 if(now!==today){today=now;refresh(snapshot,source)}
}
setInterval(checkDay,60000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkDay()})
return refresh
}

// Start all three reads together. Only the live request has priority.
const endpoint='https://data.moa.gov.tw/Service/OpenData/TransService.aspx?UnitId=QcbUEzN6E6DL&IsTransData=1'
const fields='animal_id animal_subid animal_kind animal_Variety animal_sex animal_age animal_bodytype animal_colour shelter_name shelter_tel shelter_address album_file animal_sterilization animal_bacterin animal_remark animal_update animal_place animal_closeddate animal_createtime animal_opendate'.split(' ')
const keys='id code kind breed sex age size color home tel address photo fixed vaccine note updated place end created start'.split(' ')
function valid(data,city=''){
 if(!data||!Number.isFinite(Date.parse(data.fetchedAt))||!Array.isArray(data.pets))return false
 const a=data.pets
 const coverage=city
   ? a.length>0&&a.every(p=>p&&typeof p.home==='string'&&cityOf(p)===city)
   : a.length>=5000&&new Set(a.map(p=>p?.home?.slice?.(0,3))).size>=20&&new Set(a.map(p=>p?.kind)).size===2
 return coverage&&a.every(p=>p&&keys.every(k=>typeof p[k]==='string')&&/^\d+$/.test(p.id)&&p.code&&p.home&&['狗','貓'].includes(p.kind))
  &&new Set(a.map(p=>p.id)).size===a.length
}
const includedPhotos=new Set(["1726734235880.png", "1730182142837.png", "1735627334930.png", "1735901329465.png", "1736564191806.png", "1792123317414.png", "1796004611553.png", "1796176764271.png", "1796286204247.png", "1796350311068.png", "1796350438497.png", "1796694320360.png", "1796701700127.png", "1796712522731.png", "1796714029739.png", "1796723362337.png", "1796723445125.png", "1796778651183.png", "1796862975537.png", "1796886659197.png", "1796955049466.png", "1796973519002.png", "1796980313967.png", "1796984381910.png", "1797149400419.png", "1797172267714.png", "1797215726890.png", "1797219054022.png", "1797228254201.png", "1797230164632.png", "f743f984-82d0-4e1e-99e0-a9da215397d4.JPG", "fdc0f196-93c7-45ab-a525-f67f73947a39.JPG"])
async function liveData(city='',controller=new AbortController()){
 const started=Date.now()
 const url=city?endpoint+'&animal_area_pkid='+areas[city]:endpoint
 const timeout=setTimeout(()=>controller.abort(),20000)
 try{
  const response=await fetch(url,{signal:controller.signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'})
  if(!response.ok)throw Error('HTTP '+response.status)
  const rows=await response.json()
  const pets=[]
  for(const row of rows){
   if(!['狗','貓'].includes(row.animal_kind)||row.animal_status!=='OPEN')continue
   const p={}
   fields.forEach((f,i)=>{
    if(!(f in row)&&!['animal_opendate','animal_bacterin','animal_sterilization'].includes(f))throw Error('Missing field')
    p[keys[i]]=String(row[f]??'').trim()
   })
   if(calendarDay(p.start)===null)p.start=''
   for(const date of [p.end]){
    if(date&&new Date(date).toISOString().slice(0,10)!==date)throw Error('Invalid date')
   }
   const name=p.photo.split('/').pop()
   if(includedPhotos.has(name))p.photo='photos/'+name
   if(p.start<=today&&(!p.end||p.end>=today))pets.push(p)
  }
  const fetchedAt=new Date(Date.now()+8*3600000).toISOString().slice(0,19)+'+08:00'
  const data={pets,fetchedAt,date:today,started}
  if(!valid(data,city))throw Error('Invalid dataset')
  return data
 }catch(e){
  throw Error(controller.signal.aborted?'連線逾時':e.message.startsWith('HTTP')||e instanceof TypeError?'連線失敗':'資料檢查未通過')
 }finally{clearTimeout(timeout)}
}
function bundled(){
 return new Promise(resolve=>{
  const script=document.createElement('script')
  script.src=location.protocol==='file:'?'data.js':'data.js?day='+taipeiDay()+'&slot='+Math.floor(Date.now()/3600000)
  script.onload=()=>resolve(typeof snapshot!=='undefined'?snapshot:null)
  script.onerror=()=>resolve(null)
  document.head.append(script)
 })
}
async function localCopy(data){
 const db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('furFriendsListings',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('snapshots')
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
 })
 try{
  return await new Promise((resolve,reject)=>{
   const tx=db.transaction('snapshots',data?'readwrite':'readonly')
   const store=tx.objectStore('snapshots')
   const req=store.get('last')
   req.onsuccess=()=>{
    if(data&&(!req.result||Date.parse(req.result.fetchedAt)<Date.parse(data.fetchedAt)))store.put(data,'last')
   }
   tx.oncomplete=()=>resolve(req.result)
   tx.onabort=()=>reject(tx.error)
  })
 }finally{db.close()}
}
function bounded(p,ms){
 return Promise.race([p.catch(()=>null),new Promise(resolve=>setTimeout(()=>resolve(null),ms))])
}

async function load(){
 const remote=liveData().then(data=>({data}),error=>({reason:error.message}))
 const backups=Promise.all([bounded(bundled(),8000),bounded(localCopy(),1500)]).then(([site,local])=>{
  const candidates=[[site,'網站'],[local,'瀏覽器']].filter(([d])=>valid(d))
  return candidates.sort(([a],[b])=>Date.parse(b.fetchedAt)-Date.parse(a.fetchedAt))[0]
 })
 const delay=new Promise(resolve=>setTimeout(()=>resolve({}),2000))
 let result=await Promise.race([remote,delay])
 const latest='全臺即時資料'
 const remember=d=>localCopy(d).catch(()=>{})
 if(result.data){
  remember(result.data)
  startApp(result.data,latest)
  return
 }
 const ready=backups.then(backup=>({backup}))
 let available=result.reason?await ready:await Promise.race([ready,remote])
 if(available.reason){result=available;available=await ready}
 if(available.data){
  remember(available.data)
  startApp(available.data,latest)
  return
 }
 if(available.backup){
  const [data,from]=available.backup
  const label='，顯示'+from+'備份'
  remember(data)
  const refresh=startApp(data,(result.reason||'正在更新')+label)
  if(!result.reason){
   const final=await remote
   if(final.data){
    remember(final.data)
    refresh(final.data,latest)
    return
   }
   refresh(null,final.reason+label)
  }
  // Retry once after a transient outage while the backup stays usable.
  setTimeout(async()=>{
   try{
    const data=await liveData()
    remember(data)
    refresh(data,latest)
   }catch{/* The current backup and its original timestamp remain visible. */}
  },60000)
  return
 }
 const final=await remote
 if(final.data){
  remember(final.data)
  startApp(final.data,latest)
 }else{
  $('#freshness').innerHTML='無法取得名單，請檢查網路後再試。 <button type="button">重新載入</button>'
  $('#freshness button').onclick=()=>location.reload()
  $('#date').textContent='暫無資料'
 }
}
load()
