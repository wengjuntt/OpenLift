import {Document,Paragraph,TextRun,HeadingLevel,Table,TableRow,TableCell,WidthType,Packer,ImageRun,ExternalHyperlink,UnderlineType} from 'docx'

function content(article){
  const root=article.cloneNode(true)
  root.querySelectorAll('button,.codehead,.hero>svg,style').forEach(n=>n.remove())
  root.querySelectorAll('.katex').forEach(n=>n.replaceWith(n.querySelector('annotation')?.textContent||n.textContent))
  root.querySelectorAll('input').forEach(n=>n.replaceWith(n.checked?'☑ ':'☐ '))
  return root
}
export function plainText(article){
  const root=content(article)
  for(const n of root.querySelectorAll('img'))n.replaceWith(n.alt||'')
  for(const n of root.querySelectorAll('br'))n.replaceWith('\n')
  for(const n of root.querySelectorAll('tr'))n.replaceWith(Array.from(n.cells,c=>c.textContent).join('\t')+'\n')
  for(const n of root.querySelectorAll('li')){
    if(n.parentNode.tagName==='OL')n.prepend((Array.from(n.parentNode.children).indexOf(n)+1)+'. ')
    else if(!n.classList.contains('task'))n.prepend('• ')
  }
  for(const n of root.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,pre,blockquote,table,.diagram'))n.append('\n')
  return root.textContent.replace(/\n{3,}/g,'\n\n').trimEnd().replace(/\r?\n/g,'\r\n')
}
async function figure(node){
  const img=new Image()
  img.src=node.tagName==='IMG'?node.src:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(node))
  if(!img.src.startsWith('data:'))return []
  try {
    await img.decode()
    const scale=Math.min(1,580/img.naturalWidth,810/img.naturalHeight)
    const width=Math.round(img.naturalWidth*scale),height=Math.round(img.naturalHeight*scale)
    const c=document.createElement('canvas')
    c.width=width*2;c.height=height*2
    c.getContext('2d').drawImage(img,0,0,c.width,c.height)
    const blob=await new Promise(resolve=>c.toBlob(resolve))
    return [new ImageRun({type:'png',data:await blob.arrayBuffer(),transformation:{width,height}})]
  }catch{return [new TextRun(node.alt||node.textContent)]}
}
async function inline(n,style={}){
  const tag=n.nodeName.toLowerCase()
  if(n.nodeType===3)return n.data.split('\n').map((text,i)=>new TextRun({...style,text,break:i?1:0}))
  if(tag==='br')return [new TextRun({break:1})]
  if(tag==='img'||tag==='svg')return figure(n)
  const overrides={b:{bold:true},strong:{bold:true},em:{italics:true},i:{italics:true},del:{strike:true},s:{strike:true},u:{underline:{type:UnderlineType.SINGLE}},mark:{highlight:'yellow'},sub:{subScript:true},sup:{superScript:true},code:{font:'Consolas',size:20},a:{color:'305CC7',underline:{type:UnderlineType.SINGLE}}}
  const children=[]
  for(const child of n.childNodes)if(!['ul','ol'].includes(child.localName))children.push(...await inline(child,{...style,...overrides[tag]}))
  if(tag==='a'&&/^https?:\/\//i.test(n.href))return [new ExternalHyperlink({link:n.href,children})]
  return children
}
export async function wordFile(article){
  const root=content(article),out=[]
  async function blocks(parent,level=0){
    for(const n of parent.childNodes){
      const tag=n.nodeName.toLowerCase()
      if(n.nodeType===3&&!n.textContent.trim())continue
      if(tag==='table'){
        const rows=[]
        for(const row of n.rows){
          const children=[]
          for(const c of row.cells)children.push(new TableCell({children:[new Paragraph({children:await inline(c,{bold:c.tagName==='TH'})})],shading:c.tagName==='TH'?{fill:'EAF0FD'}:undefined}))
          rows.push(new TableRow({children}))
        }
        if(rows.length)out.push(new Table({rows,width:{size:100,type:WidthType.PERCENTAGE}}))
      }else if(tag==='ol'||tag==='ul'){
        let count=n.start||1
        for(const li of n.children){
          const marker=tag==='ol'?(count++)+'. ':li.classList.contains('task')?'':'• '
          out.push(new Paragraph({indent:{left:320*(level+1)},children:[new TextRun(marker),...await inline(li)]}))
          for(const sub of li.querySelectorAll(':scope > ul,:scope > ol'))await blocks({childNodes:[sub]},level+1)
        }
      }else if(tag==='div'&&!n.classList.contains('diagram')||tag==='section')await blocks(n,level)
      else{
        const heading=/^h[1-6]$/.test(tag)?HeadingLevel['HEADING_'+tag[1]]:undefined
        const children=tag==='hr'?[new TextRun('────────────────────')]:await inline(n,tag==='blockquote'?{italics:true,color:'566682'}:{})
        out.push(new Paragraph({heading,children,spacing:{after:150,line:350},shading:tag==='pre'?{fill:'F0F3F7'}:undefined}))
      }
    }
  }
  await blocks(root)
  return Packer.toBase64String(new Document({creator:'OpenLift 升阅',styles:{default:{document:{run:{font:{ascii:'Microsoft YaHei',hAnsi:'Microsoft YaHei',eastAsia:'Microsoft YaHei'},size:22}}}},sections:[{children:out}]}))
}
