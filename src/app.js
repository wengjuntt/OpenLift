import {render,renderCharts} from './markdown'
import {createWriter} from './editor'
import {wordFile,plainText} from './export'
import guideText from './guide.md'
import {FolderOpen,ListTree,History,BookOpen,Settings2,Plus,PanelLeft,CodeXml,Search,Minus,MoveHorizontal,Ellipsis,ChevronUp,ChevronDown,X,ArrowUp,FileDown,Printer,Copy,RefreshCw,FileText,Sun,Moon,Save,FilePenLine as SaveAs,Settings,FilePlus2,FolderTree,ArrowLeft,SquarePen,Columns2,FileType,SlidersHorizontal,Palette,Heart,Info,ExternalLink,createElement} from 'lucide'
const icons={FolderOpen,ListTree,History,BookOpen,Settings2,Plus,PanelLeft,CodeXml,Search,Minus,MoveHorizontal,Ellipsis,ChevronUp,ChevronDown,X,ArrowUp,FileDown,Printer,Copy,RefreshCw,FileText,Sun,Moon,Save,SaveAs,Settings,FilePlus2,FolderTree,ArrowLeft,SquarePen,Columns2,FileType,SlidersHorizontal,Palette,Heart,Info,ExternalLink}
const icon=name=>createElement(icons[name]).outerHTML
const $=s=>document.querySelector(s)
const page=$('#page'),article=$('article'),nav=$('nav'),tabs=$('#tabs'),find=$('#find'),field=$('#find input')
const mac=!!window.webkit?.messageHandlers?.openlift
const pathKey=p=>mac?p:p.toLowerCase()
const bridge=mac?new EventTarget():window.chrome.webview
if(mac){
  document.documentElement.classList.add('mac')
  bridge.postMessage=msg=>window.webkit.messageHandlers.openlift.postMessage(msg)
  window.openLiftReceive=data=>bridge.dispatchEvent(new MessageEvent('message',{data}))
  $('#localVersion').hidden=true
  $('#font option[value="sans"]').textContent='苹方'
  for(const el of document.querySelectorAll('kbd,[title]')){
    if(el.tagName==='KBD')el.textContent=el.textContent.replaceAll('Ctrl','⌘')
    else el.title=el.title.replaceAll('Ctrl','⌘')
  }
}
const send=(type,data={})=>bridge.postMessage({type,...data})
const read=(key,fallback)=>JSON.parse(localStorage.getItem(key)||'null')??fallback
const save=(key,v)=>localStorage.setItem(key,JSON.stringify(v))
const defaults={autoUpdate:true,palette:'dark',font:'sans',spacing:'1.85',stretch:false,remember:true,zoom:100,side:true,numbers:true,sync:true,initial:'preview'}
let prefs={...defaults,...read('prefs',{})},recent=read('recent',[])
const system=matchMedia('(prefers-color-scheme:dark)'),narrow=matchMedia('(max-width:830px)')
const freshGuide=()=>({guide:true,path:'',name:'使用指南',markdown:true,text:guideText,original:guideText,view:'preview',encoding:'UTF-8',ext:'md'})
let guide=freshGuide()
const docs=[]
let doc,heads=[],mode='toc',active=-1,revision=0,hideTimer,saveTimer,chartTimer
const atHome=()=>document.body.classList.contains('home')
let folder=null
function drawLibrary(){
  const list=$('#libList')
  list.replaceChildren()
  const label=$('#libLabel')
  label.textContent=folder?folder.dir:'最近打开'
  label.title=label.textContent
  $('#clearList').hidden=!!folder||!recent.length
  $('#backRecent').hidden=!folder
  const entries=folder?folder.entries:recent
  $('#library').classList.toggle('empty',entries.length===0)
  function row(item,caption,when){
    const el=document.createElement('button')
    el.className='historyFile'
    el.title=item.path
    el.innerHTML=icon(item.folder?'FolderOpen':'FileText')+'<span class="historyInfo"><strong></strong><small></small></span><time></time>'
    el.querySelector('strong').textContent=item.name
    el.querySelector('small').textContent=caption
    el.querySelector('time').textContent=when
    el.onclick=()=>send(item.folder?'browse':'recent',{path:item.path})
    list.append(el)
  }
  if(folder?.parent)row({folder:true,path:folder.parent,name:'上一级文件夹'},folder.parent,'')
  for(const item of entries){
    let when=''
    if(item.openedAt){
      const d=new Date(item.openedAt)
      when=d.toDateString()===new Date().toDateString()
        ?d.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
        :d.toLocaleDateString('zh-CN',{month:'long',day:'numeric'})
    }
    row(item,folder?(item.folder?'文件夹':item.name.split('.').at(-1).toUpperCase()):item.path.slice(0,-item.name.length).replace(/\\$/,''),when)
  }
  if(!entries.length){
    const p=document.createElement('p')
    p.className='idleList'
    p.textContent=folder?'此文件夹里没有可打开的文档。':'还没有最近记录。打开的文件会显示在这里。'
    list.append(p)
  }
}
function showHome(){
  if(saving||exporting)return
  if(!atHome())remember()
  document.body.classList.add('home')
  $('#formatMenu').hidden=$('#more').hidden=$('#exportMenu').hidden=true
  hideFind()
  $('#resume').hidden=!doc
  $('#resume span').textContent=doc?'返回 '+doc.name:''
  drawLibrary()
  send('home')
}
function toast(text){
  $('#toast').textContent=text
  $('#toast').hidden=false
  clearTimeout(hideTimer)
  hideTimer=setTimeout(()=>$('#toast').hidden=true,2700)
}
function button(action,text,title=text){
  const b=document.createElement('button')
  b.dataset.act=action;b.title=title
  const label=document.createElement('span')
  label.textContent=text
  b.append(label)
  return b
}
function drawTabs(){
  tabs.replaceChildren()
  for(const file of docs){
    const tab=document.createElement('div')
    tab.className='tab'+(file.dirty?' dirty':'')+(file===doc?' on':'')
    tab.tabIndex=0;tab.role='tab';tab.ariaSelected=String(file===doc)
    tab.title=file.path||file.name
    const label=document.createElement('span')
    label.textContent=file.name
    const close=button('close','','关闭标签 (Ctrl+W)')
    close.innerHTML=icon('X')
    tab.innerHTML=icon(file.guide?'BookOpen':'FileText')
    tab.append(label,close)
    tab.onclick=e=>close.contains(e.target)?remove(file):select(file)
    tab.onkeydown=e=>{if(e.key==='Enter'&&e.target===tab)select(file)}
    tab.onauxclick=e=>{if(e.button===1)remove(file)}
    tabs.append(tab)
  }
  $('#tabs .on')?.scrollIntoView({block:'nearest',inline:'nearest'})
}
tabs.onwheel=e=>{tabs.scrollLeft+=e.deltaY}
async function remove(file){
  if(!await mayClose(file)||!docs.includes(file))return
  if(file===guide)Object.assign(guide,{edited:false,text:guideText,name:'使用指南',original:guideText,dirty:false,view:'preview',state:null})
  const i=docs.indexOf(file)
  docs.splice(i,1)
  if(!docs.length){
    doc=null;clearTimeout(paintTimer);clearTimeout(chartTimer);revision++
    article.replaceChildren();tabs.replaceChildren();nav.replaceChildren()
    return showHome()
  }
  if(file===doc)select(docs[Math.min(i,docs.length-1)],true)
  else drawTabs()
}
function drawNav(next=mode){
  mode=next;active=-1
  $('#toc').classList.toggle('on',mode==='toc')
  $('#history').classList.toggle('on',mode==='history')
  nav.replaceChildren()
  if(mode==='toc'){
    const base=Math.min(...heads.map(h=>h.level))
    heads.forEach((h,i)=>{
      const btn=button('jump',h.label)
      btn.style.paddingLeft=(13+(h.level-base)*15)+'px'
      btn.onclick=()=>{if(doc.view!=='source')jump(h.el);if(doc.view!=='preview')writer.locate(h.line);collapse()}
      nav.append(btn)
    })
    if(!heads.length)nav.innerHTML='<div class="muted">当前文档没有标题</div>'
  }else{
    for(const item of recent){
      const row=document.createElement('div')
      row.className='recent'
      const btn=button('recent',item.name,item.path),del=button('forget','','从最近列表移除')
      btn.insertAdjacentHTML('afterbegin',icon('FileText'))
      btn.onclick=()=>{send('recent',{path:item.path});collapse()}
      del.innerHTML=icon('X')
      del.onclick=()=>{recent=recent.filter(r=>r!==item);save('recent',recent);drawLibrary();drawNav()}
      row.append(btn,del);nav.append(row)
    }
    if(recent.length)nav.append(button('clear','清空最近记录'))
    else nav.innerHTML='<div class="muted">还没有打开过文档</div>'
  }
  progress()
}
function remember(){
  if(!doc||atHome())return
  const sc=doc.view==='source'?writer.scroller:page
  doc.pos=sc.scrollTop/Math.max(1,sc.scrollHeight-sc.clientHeight)
  if(!prefs.remember||!doc.path)return
  const item=recent.find(r=>r.path===doc.path)
  if(item)item.pos=doc.pos
  save('recent',recent)
}
function progress(){
  if(!doc||atHome())return
  const sc=doc.view==='source'?writer.scroller:page
  const max=sc.scrollHeight-sc.clientHeight, ratio=max<=0?1:sc.scrollTop/max
  $('#progress').textContent= Math.round(100*ratio)+'%'
  $('#track div').style.width=$('#progress').textContent
  $('#up').hidden=page.scrollTop<350
  if(mode!=='toc'||!heads.length)return
  let i=heads.findLastIndex(h=>h.el.getBoundingClientRect().top<=page.getBoundingClientRect().top+50)
  if(doc.view==='source'){
    const approxLine=ratio*writer.lineCount
    i=heads.findLastIndex(h=>h.line<=approxLine)
  }
  if(ratio>.999&&max>0)i=heads.length-1
  i=Math.max(0,i)
  if(i===active)return
  nav.children[active]?.classList.remove('on')
  active=i
  const el=nav.children[i]
  if(el){el.classList.add('on');el.scrollIntoView({block:'nearest'})}
}
page.onscroll=()=>{
  sync(page,writer.scroller)
  progress()
  clearTimeout(saveTimer);saveTimer=setTimeout(remember,180)
}
window.addEventListener('blur',remember)
new ResizeObserver(progress).observe(article)
function jump(el){
  if(!el)return
  page.scrollTop+=el.getBoundingClientRect().top-page.getBoundingClientRect().top-25
  progress()
}
function anchor(hash){
  let id=hash
  try{id=decodeURIComponent(id)}catch{}
  const el=heads.find(h=>h.slug===id.toLowerCase())?.el||document.getElementById(id)
  if(el&&article.contains(el))jump(el)
  else toast('没有找到该章节')
}
function collapse(){if(narrow.matches)document.body.classList.add('closed')}
let exportNotice,paintTimer,saving,closing=false,exporting=false,counter=0,syncing=null,releaseSync
const writer=createWriter({send,notify:toast,scroll:el=>{if(doc&&!atHome()&&doc.view!=='preview'){sync(el,page);progress()}},change:text=>{
  if(doc.view==='preview')return
  changeText(text)
}})
function changeText(text){
  if(doc.guide&&!doc.edited){
    doc.edited=true
    doc.name='使用指南.md'
  }
  const old=doc.dirty
  doc.text=text;doc.dirty=doc.text!==doc.original
  if(old!==doc.dirty)drawTabs()
  if(!doc.dirty&&doc.conflict){doc.conflict=false;send('reload')}
  status()
  clearTimeout(paintTimer)
  paintTimer=setTimeout(()=>refresh(),130)
}
function status(){
  $('#reload').disabled=!doc.path||doc.dirty
  $('#status').textContent=doc.conflict?'外部已修改 · 请另存为':doc.dirty?'未保存':doc.path?'已保存':''
  $('#words').textContent=doc.text.replace(/\s/g,'').length.toLocaleString()+' 字符'
}
function sync(from,to){
  if(!doc||atHome()||doc.view!=='split'||!prefs.sync||syncing===from||!to)return
  const k=from.scrollTop/Math.max(1,from.scrollHeight-from.clientHeight)
  syncing=to
  to.scrollTop=k*(to.scrollHeight-to.clientHeight)
  clearTimeout(releaseSync);releaseSync=setTimeout(()=>syncing=null,70)
}
function refresh(){
  clearTimeout(paintTimer)
  const rev=++revision
  const top=page.scrollTop
  try{heads=render(article,doc,icon)}
  catch(e){article.textContent=doc.text;heads=[];toast('排版失败，已显示原文');console.error(e)}
  drawNav(mode)
  let i=0
  for(const img of article.querySelectorAll('img')){
    const url=img.dataset.file,token=rev+'-'+i++
    img.dataset.token=token
    if(/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(url))img.src=url
    else if(doc.path && url && !/^[a-z]+:|^[/\\]/i.test(url))send('image',{path:doc.path,url,token})
    else brokenImage(img)
  }
  page.scrollTop=top
  clearTimeout(chartTimer)
  if(article.querySelector('.diagram'))chartTimer=setTimeout(()=>{
    renderCharts(article,isDark(),()=>rev===revision).catch(()=>toast('图表加载失败，已保留源码'))
  },doc.guide?100:0)
  if(!find.hidden)field.oninput()
  progress()
}
function select(file,force=false,hash=''){
  if(!file||(doc===file&&!force&&!atHome()))return
  if(doc!==file)remember()
  clearTimeout(saveTimer)
  document.body.classList.remove('home')
  doc=file
  if(!docs.includes(doc))docs.push(doc)
  if(hash)doc.view='preview'
  hideFind()
  drawTabs()
  for(const view of ['preview','source','split'])$('#'+view).classList.toggle('on',doc.view===view)
  $('#reload').disabled=!doc.path||doc.dirty
  document.body.classList.toggle('editing',doc.view==='source')
  document.body.classList.toggle('split',doc.view==='split')
  $('#format').textContent=doc.markdown?'Markdown':doc.ext.toUpperCase()
  $('#encoding').textContent=doc.encoding
  status()
  send('active',{path:doc.path,stamp:doc.stamp||'',name:doc.name})
  mode='toc'
  writer.load(doc,prefs)
  refresh()
  page.scrollTop=(file.pos||0)*(page.scrollHeight-page.clientHeight)
  if(hash)anchor(hash)
  if(doc.view==='preview')page.focus({preventScroll:true})
  else writer.focus()
}
function switchView(next){
  if(doc.view===next)return
  remember()
  doc.view=next
  select(doc,true)
}
function newFile(){
  const name='未命名'+(++counter)+'.md'
  select({name,original:'',text:'',path:'',markdown:true,ext:'md',encoding:'UTF-8',view:'split',eol:'crlf'})
  collapse()
}
function saveFile(as=false,file=doc){
  if(saving||exporting)return Promise.resolve(false)
  if(file.guide&&!file.edited&&!as)as=true
  return new Promise(resolve=>{
    saving={file,resolve,text:file.text}
    send(as?'saveAs':'save',{path:file.path,name:file.guide?'使用指南.md':file.name,text:file.text,
      encoding:file.encoding,bom:String(!!file.bom),eol:file.eol||'lf',stamp:file.stamp||'',
      other:JSON.stringify(docs.filter(f=>f!==file&&f.path).map(f=>f.path))})
  })
}
function addRecent(file){
  recent=[{name:file.name,path:file.path,openedAt:Date.now(),pos:file.pos||0},...recent.filter(r=>pathKey(r.path)!==pathKey(file.path))].slice(0,30)
  save('recent',recent)
}
async function mayClose(file){
  if(!file.dirty)return true
  const dialog=$('#unsaved')
  if(dialog.open||saving)return false
  dialog.querySelector('p').textContent='「'+file.name+'」有未保存的修改。'
  dialog.returnValue='cancel'
  dialog.showModal()
  const answer=await new Promise(resolve=>dialog.onclose=()=>resolve(dialog.returnValue))
  return answer==='discard'||(answer==='save'&&await saveFile(false,file)&&!file.dirty)
}
$('#unsaved').onclick=e=>{if(e.target.value)$('#unsaved').close(e.target.value)}
async function quit(install=false){
  if(closing||saving||exporting||$('#unsaved').open)return
  closing=true
  try{
    remember()
    if($('#settings').open)$('#settings').close()
    for(const file of docs)if(!await mayClose(file))return
    send(install?'installUpdate':'exit')
  }finally{closing=false}
}
async function exportAs(type){
  if(exporting||saving){toast('请等待上一次操作完成');return}
  exporting=true
  $('#export').disabled=true
  hideFind()
  const file=doc
  try{
    refresh()
    clearTimeout(chartTimer)
    const rev=revision
    await renderCharts(article,isDark(),()=>rev===revision)
    const pending=Array.from(article.querySelectorAll('img[data-token]'))
    for(let i=0;i<60&&pending.some(el=>!el.src&&!el.classList.contains('bad'));i++)await new Promise(r=>setTimeout(r,40))
    await Promise.allSettled(pending.filter(el=>el.src).map(el=>el.decode()))
    await document.fonts.ready
    const data=type==='docx'?await wordFile(article):type==='txt'?(file.markdown?plainText(article):file.text):''
    if(rev!==revision||file!==doc)throw new Error('文档已变化，请重新导出')
    send(type,{data,name:file.name,other:JSON.stringify(docs.filter(f=>f.path).map(f=>f.path))})
  }catch(err){exporting=false;$('#export').disabled=false;toast('导出失败 · '+err.message)}
}
function brokenImage(img){
  img.classList.add('bad')
  img.alt='〔'+(img.alt||'图片')+' · 未加载〕'
  img.title='支持文档目录内的本地 PNG、JPEG、WebP、GIF、BMP 和 AVIF 图片，最大 12 MB'
}
article.onclick=e=>{
  const link=e.target.closest('a')
  if(!link)return
  e.preventDefault()
  const url=link.getAttribute('href')||''
  if(url.startsWith('#'))anchor(url.slice(1))
  else if(/^https?:\/\//i.test(url))send('browser',{url})
  else if(url&&doc.path)send('link',{path:doc.path,url})
}
bridge.addEventListener('message',({data:d})=>{
  if(d.type==='folder'){folder=d;drawLibrary();return}
  if(d.type==='file'){
    remember()
    let file=docs.find(f=>pathKey(f.path)===pathKey(d.path))
    const old=recent.find(r=>r.path===d.path)
    if(d.refresh&&!file)return
    if(file?.dirty){
      if(!d.refresh)select(file)
      if(d.stamp!==file.stamp){
        file.conflict=true
        status()
        toast('文件在外部已修改，当前编辑已保留。请另存为。')
      }
      return
    }
    if(!file)file={pos:prefs.remember?old?.pos:0,view:prefs.initial}
    const eol=d.text.includes('\r\n')?'crlf':d.text.includes('\r')?'cr':'lf'
    d.text=d.text.replace(/\r\n?/g,'\n')
    Object.assign(file,d,{original:d.text,eol,state:null,conflict:false})
    if(!d.refresh)addRecent(file)
    if(!d.refresh||file===doc&&!atHome())select(file,true,d.hash)
    if(d.refresh)toast('已重新加载 '+file.name)
  }else if(d.type==='saved'&&saving){
    const {file,text,resolve}=saving
    saving=null
    if(file.guide)guide=freshGuide()
    Object.assign(file,d,{guide:false,original:text,dirty:file.text!==text,conflict:false})
    addRecent(file)
    if(atHome())drawLibrary();else{remember();select(doc,true)}
    resolve(true);toast('已保存 '+d.name)
  }else if(d.type==='cancel'&&saving){
    saving.resolve(false);saving=null
  }else if(d.type==='notice'&&d.message.startsWith('已导出 ')){
    exportNotice=d.message
  }else if(d.type==='exportEnd'){
    exporting=false
    $('#export').disabled=false
    if(exportNotice){toast(exportNotice);exportNotice=null}
  }
  else if(d.type==='requestClose'){quit()}
  else if(d.type==='update')showUpdateState(d)
  else if(d.type==='about')openAbout()
  else if(d.type==='version')$('#versionInfo').textContent=d.message
  else if(d.type==='paste')writer.paste(d.text)
  else if(d.type==='image'){
    const el=article.querySelector('img[data-token="'+d.token+'"]')
    if(el){if(d.src)el.src=d.src;else brokenImage(el)}
  }else if(d.message)toast(d.message)
})
let ranges=[],current=-1
function highlight(index){
  if(!ranges.length)return
  current=(index+ranges.length)%ranges.length
  const r=ranges[current]
  if(CSS.highlights&&window.Highlight)CSS.highlights.set('current',new Highlight(r))
  else window.getSelection().setBaseAndExtent(r.startContainer,r.startOffset,r.endContainer,r.endOffset)
  $('#find small').textContent=(current+1)+' / '+ranges.length
  const rect=r.getBoundingClientRect(),box=page.getBoundingClientRect()
  if(rect.top<box.top+60||rect.bottom>box.bottom)page.scrollTop+=rect.top-box.top-page.clientHeight*.38
  const pre=r.startContainer.parentElement.closest('pre')
  if(pre)pre.scrollLeft+=rect.left-pre.getBoundingClientRect().left-45
}
function clearSearch(){ranges=[];current=-1;CSS.highlights?.clear();$('#find small').textContent=''}
function hideFind(){find.hidden=true;clearSearch()}
field.oninput=()=>{
  clearSearch()
  const q=field.value
  if(!q)return
  const walker=document.createTreeWalker(article,NodeFilter.SHOW_TEXT)
  const regex=new RegExp(q.replace(/[.*+?^$\{\}()|[\]\\]/g,'\\$&'),'ig')
  let block=null,parts=[],text=''
  function matchBlock(){
    let first=0,last=0
    for(const m of text.matchAll(regex)){
      if(ranges.length>=5000)break
      const end=m.index+m[0].length
      while(parts[first].end<=m.index)first++
      while(parts[last].end<end)last++
      const r=new Range()
      r.setStart(parts[first].node,m.index-parts[first].start)
      r.setEnd(parts[last].node,end-parts[last].start)
      ranges.push(r)
    }
    parts=[];text=''
  }
  while(walker.nextNode()&&ranges.length<5000){
    const node=walker.currentNode
    if(node.parentElement.closest('button,style,math,.katex-mathml'))continue
    const parent=node.parentElement.closest('p,li,pre,div,h1,h2,h3,h4,h5,h6,td,th,summary,text')
    if(parent!==block){matchBlock();block=parent}
    parts.push({start:text.length,end:text.length+node.length,node})
    text+=node.data
  }
  matchBlock()
  if(CSS.highlights&&window.Highlight)CSS.highlights.set('hits',new Highlight(...ranges))
  if(!ranges.length)$('#find small').textContent='无结果'
  else highlight(0)
}
function isDark(){return prefs.palette==='dark'||(prefs.palette==='system'&&system.matches)}
function apply(){
  const root=document.documentElement
  const changed=root.classList.contains('dark')!==isDark()
  root.classList.toggle('dark',isDark())
  send('theme',{mode:isDark()?'dark':'light'})
  root.style.setProperty('--type',`var(--${prefs.font})`)
  root.style.setProperty('--leading',prefs.spacing)
  root.style.setProperty('--size',(prefs.zoom*.16)+'px')
  $('#zoom').textContent=prefs.zoom+'%'
  $('#theme').innerHTML=icon(isDark()?'Sun':'Moon')
  $('#wide').classList.toggle('on',prefs.stretch)
  document.body.classList.toggle('wide',prefs.stretch)
  for(const el of document.querySelectorAll('#settings select,#settings input')){
    el[el.type==='checkbox'?'checked':'value']=prefs[el.id]
  }
  save('prefs',prefs)
  writer.configure(prefs)
  for(const name of ['light','dark'])$('[data-act="'+name+'"]').classList.toggle('on',prefs.palette===name)
  if(changed&&doc&&!atHome()&&article.querySelector('.diagram'))refresh()
  progress()
}
function resize(delta){
  prefs.zoom=delta?Math.min(200,Math.max(60,prefs.zoom+delta)):100
  apply()
}
function section(id){
  for(const el of document.querySelectorAll('#sections button'))el.classList.toggle('on',el.dataset.section===id)
  for(const el of document.querySelectorAll('.options section'))el.hidden=el.id!==id
  $('.options').scrollTop=0
}
function contextEdit(e){
  if(e.target.closest('button,input')||e.type!=='contextmenu'&&e.target.closest('a'))return
  e.preventDefault()
  const selected=window.getSelection().toString()
  const block=e.target.closest('[data-line]')
  const line=Math.max(0,parseInt(block?.dataset.line,10)||0)
  let offset=0
  const caret=document.caretRangeFromPoint(e.clientX,e.clientY)
  if(caret&&block?.contains(caret.startContainer)){
    const range=document.createRange()
    range.selectNodeContents(block);range.setEnd(caret.startContainer,caret.startOffset)
    offset=range.toString().length+(doc.text.split('\n')[line]?.match(/^#+\s+|^[-*+]\s+|^\d+\.\s+/)?.[0].length||0)
  }
  if(doc.view==='preview')switchView('split')
  writer.locate(line,selected,offset)
  if(e.type==='contextmenu')writer.popup(e)
}
article.oncontextmenu=contextEdit
article.ondblclick=contextEdit
article.onchange=e=>{
  if(e.target.type!=='checkbox')return
  const n=Number(e.target.closest('li')?.dataset.line)
  if(!Number.isInteger(n))return
  const rows=doc.text.split('\n')
  rows[n]=rows[n].replace(/\[[ xX]\]/,e.target.checked?'[x]':'[ ]')
  changeText(rows.join('\n'))
  if(doc.view!=='preview')writer.load(doc,prefs)
}
const divider=$('#divider')
divider.onpointerdown=e=>divider.setPointerCapture(e.pointerId)
divider.onpointermove=e=>{
  if(!divider.hasPointerCapture(e.pointerId))return
  const r=$('#panes').getBoundingClientRect()
  $('#panes').style.setProperty('--ratio',Math.min(75,Math.max(25,(e.clientX-r.left)/r.width*100))+'%')
}
divider.ondblclick=()=>$('#panes').style.removeProperty('--ratio')
let updateState='idle'
function openAbout(){
  if(!$('#settings').open)$('#settings').showModal()
  section('about')
  $('.options').scrollTop=0
}
function showUpdateState({state,message}){
  updateState=state
  $('#updateButton').disabled=['checking','downloading'].includes(state)
  $('#updateButton span').textContent=state==='ready'?'重启并更新':'检查更新'
  $('#updateBadge').hidden=state!=='ready'
  $('#updateState').textContent=message
  if(state==='error'&&!$('#settings').open&&$('#restart').returnValue==='restart'){
    $('#restart').returnValue=''
    openAbout()
  }
}
function checkUpdates(){
  if(!['checking','downloading','ready'].includes(updateState))send('checkUpdate')
}
$('#restart').onclick=e=>{if(e.target.value)$('#restart').close(e.target.value)}
$('#restart').onclose=()=>{if($('#restart').returnValue==='restart')quit(true)}
const actions={
  releases:()=>send('browser',{url:'https://github.com/wengjuntt/OpenLift/releases/latest'}),
  showUpdate:openAbout,
  update:()=>{if(updateState==='ready')$('#restart').showModal();else checkUpdates()},
  home:showHome,resume:()=>select(doc,true),folder:()=>send('folder'),
  backRecent:()=>{folder=null;drawLibrary()},
  open:()=>send('open'),new:newFile,save:()=>saveFile(),saveAs:()=>saveFile(true),
  toc:()=>drawNav('toc'),history:()=>drawNav('history'),
  guide:()=>{select(guide);collapse()},
  clear:()=>{recent=[];save('recent',recent);drawNav()},
  theme:()=>{prefs.palette=isDark()?'light':'dark';apply()},
  light:()=>{prefs.palette='light';apply()},dark:()=>{prefs.palette='dark';apply()},
  side:()=>{const hidden=document.body.classList.toggle('closed');if(!narrow.matches){prefs.side=!hidden;apply()}},
  wide:()=>{prefs.stretch=!prefs.stretch;apply()},
  more:()=>$('#more').hidden=!$('#more').hidden,
  export:()=>$('#exportMenu').hidden=!$('#exportMenu').hidden,
  settings:()=>{section('general');$('#settings').showModal()},
  dismiss:()=>$('#settings').close(),
  defaults:()=>{prefs={...defaults};apply();updateSide()},
  preview:()=>switchView('preview'),source:()=>switchView('source'),split:()=>switchView('split'),
  minus:()=>resize(-10),plus:()=>resize(10),reset:()=>resize(0),
  top:()=>page.scrollTo({top:0,behavior:'smooth'}),
  pdf:()=>exportAs('pdf'),txt:()=>exportAs('txt'),docx:()=>exportAs('docx'),print:()=>{hideFind();send('print')},
  copyall:()=>{if(doc.text)send('copy',{text:doc.text})},
  copy:btn=>{const text=btn.parentNode.nextElementSibling?.textContent;if(text)send('copy',{text})},
  search:()=>{if(doc.view==='source')return writer.search();find.hidden=false;field.focus();field.select();field.oninput()},
  next:()=>highlight(current+1),prev:()=>highlight(current-1),
  end:()=>{hideFind();if(doc.view==='preview')page.focus();else writer.focus()},
  reload:()=>{if(!doc.dirty)send('reload');else toast('请先保存修改')},
  version:()=>send('checkVersion'),
  douyin:()=>send('browser',{url:'https://www.douyin.com/user/MS4wLjABAAAAOvq99syoK1rWeZvZ8A1cK0CWth8X0BBVdPW9SvVJH2k'}),
  bili:()=>send('browser',{url:'https://space.bilibili.com/289603672'})
}
for(const el of document.querySelectorAll('[data-i]'))el.outerHTML=icon(el.dataset.i)
document.addEventListener('click',e=>{
  const btn=e.target.closest('button'),a=btn?.dataset.act
  if(narrow.matches&&!document.body.classList.contains('closed')&&e.target.closest('main')){collapse();return}
  if(a!=='more')$('#more').hidden=true
  if(a!=='export')$('#exportMenu').hidden=true
  if(btn?.dataset.section)section(btn.dataset.section)
  if(actions[a])actions[a](btn)
})
$('#settings').onchange=({target:el})=>{
  prefs[el.id]=el.type==='checkbox'?el.checked:el.value
  if(el.id==='autoUpdate'&&el.checked)checkUpdates()
  if(!prefs.remember){recent.forEach(r=>r.pos=0);save('recent',recent)}
  apply()
}
window.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]')||e.isComposing)return
  let a,key=e.key.toLowerCase()
  const mod=mac?e.metaKey:e.ctrlKey
  if(atHome()){
    if(mod&&(key==='n'||key==='o')){e.preventDefault();if(key==='n')newFile();else send('open')}
    if(key==='escape'&&doc)select(doc,true)
    return
  }
  if((mod||(mac&&e.ctrlKey&&key==='tab'))&&!e.altKey){
    if(!e.shiftKey&&doc.view!=='preview'&&['b','i','u','k'].includes(key)){
      e.preventDefault();writer.format(({b:15,i:16,u:18,k:20})[key]);return
    }
    a=({n:'new',o:'open',b:'side',f:'search',p:'print',s:e.shiftKey?'saveAs':'save','+':'plus','=':'plus','-':'minus','0':'reset','/':doc.view!=='preview'?'preview':'source'})[key]
    if(key==='w'){e.preventDefault();remove(doc)}
    if(key==='tab'){e.preventDefault();select(docs[(docs.indexOf(doc)+(e.shiftKey?-1:1)+docs.length)%docs.length])}
  }else if(key==='escape'){
    $('#more').hidden=$('#exportMenu').hidden=$('#formatMenu').hidden=true;collapse()
    if(!find.hidden)a='end'
  }else if(key==='enter'&&e.target===field)a=e.shiftKey?'prev':'next'
  else if(key==='f5')a='reload'
  if(a){e.preventDefault();e.stopPropagation();actions[a]()}
},true)
window.addEventListener('wheel',e=>{if(e.ctrlKey){e.preventDefault();resize(e.deltaY<0?10:-10)}},{passive:false})
window.ondragover=e=>{e.preventDefault();if(e.dataTransfer.types.includes('Files')){$('#drop').hidden=false;e.dataTransfer.dropEffect='copy'}}
window.ondragleave=e=>{if(!e.relatedTarget)$('#drop').hidden=true}
window.ondrop=e=>{
  e.preventDefault();$('#drop').hidden=true
  const files=Array.from(e.dataTransfer.files)
  if(files.length&&!mac)bridge.postMessageWithAdditionalObjects({type:'drop'},files)
}
function updateSide(){document.body.classList.toggle('closed',narrow.matches||!prefs.side)}
narrow.onchange=updateSide
system.onchange=apply
updateSide()
apply()
showHome()
send('ready')
setTimeout(()=>{if(prefs.autoUpdate)checkUpdates()},3500)
setInterval(()=>{if(prefs.autoUpdate)checkUpdates()},24*60*60*1000)
