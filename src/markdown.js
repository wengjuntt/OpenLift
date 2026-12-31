import MarkdownIt from 'markdown-it'
import footnote from 'markdown-it-footnote'
import clean from 'dompurify'
import hljs from '@highlightjs/cdn-assets/es/highlight.js'
import katex from 'katex'

const md = MarkdownIt({html:true,linkify:true}).use(footnote)
const escape = md.utils.escapeHtml
const highlight = (text,language) => text.length < 250000 && language && hljs.getLanguage(language)
  ? hljs.highlight(text,{language,ignoreIllegals:true}).value : escape(text)

md.inline.ruler.before('escape','formula',(s,silent)=>{
  const start=s.pos, src=s.src
  if(src[start]!=='$')return false
  const mark=src[start+1]==='$'?'$$':'$'
  if(mark==='$' && /\s/.test(src[start+1]))return false
  let end=src.indexOf(mark,start+mark.length)
  while(end>0 && src[end-1]==='\\')end=src.indexOf(mark,end+1)
  if(end<=start+mark.length || end>=s.posMax || (mark==='$' && (/\s/.test(src[end-1]) || /\d/.test(src[end+1]))))return false
  if(!silent){
    const token=s.push('formula','',0)
    token.content=src.slice(start+mark.length,end)
    token.block=mark==='$$'
  }
  s.pos=end+mark.length
  return true
})
md.block.ruler.before('fence','formula',(s,line,end,silent)=>{
  const get=i=>s.src.slice(s.bMarks[i]+s.tShift[i],s.eMarks[i]).trim()
  if(!get(line).startsWith('$$'))return false
  let last=line
  if(get(line).length<4 || !get(line).endsWith('$$')){
    do{last++}while(last<end&&!get(last).endsWith('$$'))
    if(last===end)return false
  }
  if(!silent){
    const token=s.push('formula','',0)
    token.content=s.getLines(line,last+1,0,false).trim().slice(2,-2).trim()
    token.block=true
    s.line=last+1
  }
  return true
})
md.renderer.rules.formula=(ts,i,o,env)=>{
  const t=ts[i], n=env.math.push(t)-1
  return `<span data-formula="${n}"></span>`
}
md.renderer.rules.fence=(ts,i,o,env)=>{
  const code=ts[i].content, lang=ts[i].info.trim().split(/\s/)[0].toLowerCase()
  if(lang==='mermaid' && code.length<50000)return `<div data-chart="${env.charts.push(code)-1}"></div>`
  return `<div class="block" data-line="${ts[i].map[0]}"><div class="codehead">${escape(lang || 'text')}</div><pre><code>${highlight(code,lang)}</code></pre></div>`
}
const safe = {
  ALLOWED_TAGS: 'a em strong s del b i u br hr p ul ol li h1 h2 h3 h4 h5 h6 code pre div span table tr th td thead tbody img section small sub sup mark details summary blockquote kbd samp dl dt dd ins abbr'.split(' '),
  ALLOWED_ATTR: 'href title src alt class start colspan rowspan align open data-formula data-chart data-heading data-image data-line id'.split(' '),
  ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false
}
clean.addHook('uponSanitizeAttribute',(node,attr)=>{
  if(attr.attrName==='class'){
    attr.attrValue=attr.attrValue.split(/\s+/).filter(c=>/^(hljs-[\w-]+|footnote[\w-]*|block|codehead)$/.test(c)).join(' ')
  }
  if(attr.attrName==='id' && !/^fn(ref)?\d+(:\d+)?$/.test(attr.attrValue))attr.keepAttr=false
  if(attr.attrName==='src')attr.keepAttr=false
})

function source(article,doc,heads){
  if(doc.text.length>1500000){
    const pre=document.createElement('pre')
    pre.className='plain'
    pre.textContent=doc.text
    article.replaceChildren(pre)
    heads.length=0
    return
  }
  const lang=doc.markdown?'markdown':doc.ext
  const fragment=document.createElement('template')
  fragment.innerHTML=highlight(doc.text,lang)
  const lines=[[]]
  // Split highlighted text nodes at line breaks while keeping token colors.
  const walk=document.createTreeWalker(fragment.content,NodeFilter.SHOW_TEXT)
  while(walk.nextNode()){
    const node=walk.currentNode
    node.data.split(/\r?\n/).forEach((str,i)=>{
      if(i)lines.push([])
      if(str)lines.at(-1).push(node.parentElement?`<span class="${node.parentElement.className}">${escape(str)}</span>`:escape(str))
    })
  }
  article.innerHTML=lines.map((v,i)=>`<div class="line" data-n="${i+1}"><code>${v.join('')||'<br>'}</code></div>`).join('')
  heads.forEach(h=>h.el=article.children[h.line])
}

let diagrams
export async function renderCharts(article,dark,valid){
  const items=article.querySelectorAll('.diagram')
  if(!items.length)return
  if(!diagrams)diagrams=new Promise((resolve,reject)=>{
    const el=document.createElement('script')
    el.src='mermaid.min.js'
    el.onload=()=>resolve(window.mermaid)
    el.onerror=reject
    document.head.append(el)
  })
  const mermaid=await diagrams
  if(!valid())return
  mermaid.initialize({startOnLoad:false,securityLevel:'strict',htmlLabels:false,theme:dark?'dark':'forest',
    fontFamily:'Microsoft YaHei UI, sans-serif',suppressErrorRendering:true})
  for(const item of items){
    if(!valid())return
    try{
      const {svg}=await mermaid.render('chart'+crypto.randomUUID(),item.textContent)
      if(valid())item.innerHTML=svg
    }catch{item.className='';item.title='图表语法无法解析，已显示原文'}
  }
}
export function render(article,doc,icon){
  const env={charts:[],math:[]}
  const tokens=doc.markdown?md.parse(doc.text,env):[]
  const heads=[]
  tokens.forEach((t,i)=>{
    if(t.map&&t.nesting===1)t.attrSet('data-line',String(t.map[0]))
    if(t.type!=='heading_open')return
    const label=tokens[i+1].children.filter(x=>!x.type.includes('html')).map(x=>x.content).join('').trim()
    t.attrSet('data-heading',String(heads.length))
    heads.push({label,level:Number(t.tag[1]),line:t.map[0]})
  })
  if(doc.raw){source(article,doc,heads);return heads}
  if(!doc.markdown){
    article.innerHTML='<pre class="plain">'+highlight(doc.text,doc.ext)+'</pre>'
    return []
  }
  const html=md.renderer.render(tokens,md.options,env)
  // A template holds inert DOM. Extract image URLs without starting a network request.
  const template=document.createElement('template')
  template.innerHTML=html
  const images=[]
  for(const img of template.content.querySelectorAll('img')){
    img.dataset.image=images.push(img.getAttribute('src')||'')-1
    img.removeAttribute('src')
  }
  article.replaceChildren(clean.sanitize(template.content,{...safe,RETURN_DOM_FRAGMENT:true}))
  const ids=new Set()
  heads.forEach((h,i)=>{
    h.el=article.querySelector('[data-heading="'+i+'"]')
    if(!h.el)return
    let id=h.label.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu,'').trim().replace(/\s+/g,'-'),base=id||'section',index=1
    id=base
    while(ids.has(id))id=base+'-'+index++
    ids.add(id);h.slug=id;h.el.id='section-'+i
  })
  for(const img of article.querySelectorAll('img')){
    img.dataset.file=images[img.dataset.image]||''
  }
  for(const span of article.querySelectorAll('[data-formula]')){
    const t=env.math[span.dataset.formula]
    if(t)katex.render(t.content,span,{displayMode:t.block,throwOnError:false,trust:false,maxExpand:500,maxSize:20})
  }
  for(const div of article.querySelectorAll('[data-chart]')){
    div.className='diagram'
    div.textContent=env.charts[div.dataset.chart]||''
  }
  for(const li of article.querySelectorAll('li')){
    let node=li.firstChild
    if(node?.nodeName==='P')node=node.firstChild
    if(node?.nodeType!==3||!/^\[[ xX]\]\s/.test(node.data))continue
    const box=document.createElement('input')
    box.type='checkbox';box.checked=node.data[1]!==' ';box.tabIndex=-1
    box.title="切换任务状态"
    node.deleteData(0,4);node.before(box);li.classList.add('task')
  }
  for(const table of article.querySelectorAll('table')){
    const div=document.createElement('div')
    div.className='table';table.replaceWith(div);div.append(table)
  }
  for(const head of article.querySelectorAll('.codehead')){
    const btn=document.createElement('button')
    btn.innerHTML=icon('Copy')+'复制'
    btn.dataset.act='copy';head.append(btn)
  }
  if(doc.guide&&!doc.edited){
    const hero=document.createElement('div'), h=article.firstElementChild, p=h.nextElementSibling
    hero.className='hero'
    hero.append(h,p);article.prepend(hero)
    const button=document.createElement('button')
    button.dataset.act='new'
    button.innerHTML=icon('FilePlus2')+'新建文档'
    const open=document.createElement('button')
    open.dataset.act='open';open.innerHTML=icon('FolderOpen')+'打开文档'
    hero.append(button,open)
    hero.insertAdjacentHTML('beforeend','<svg viewBox="0 0 300 180" fill="none" aria-hidden="true"><path d="M-24 156Q136 169 93 122C71 105 44 149 106 137Q143 131 181 94" stroke="#83a3e3" stroke-width="1.8" stroke-dasharray="5 5"/><g transform="rotate(-12 182 90)"><path d="M104 65L254 40 179 136 163 95Z" fill="#7297ec"/><path d="M104 65L254 40 163 95Z" fill="#fff"/><path d="M163 95L254 40 182 105 179 136Z" fill="#3255af"/><path d="M182 105L254 40 226 129Z" fill="#aec6ff"/></g><path d="M92 34v18m-9-9h18M255 120v14m-7-7h14M158 25v10m-5-5h10" stroke="#83a3e3" stroke-width="2" stroke-linecap="round"/></svg>')
    heads[0].el=hero
    hero.id=h.id;h.removeAttribute('id')
  }
  return heads.filter(h=>h.el)
}
