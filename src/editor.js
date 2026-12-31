import {EditorView,lineNumbers,keymap,highlightActiveLine,drawSelection} from '@codemirror/view'
import {EditorState,Compartment} from '@codemirror/state'
import {history,historyKeymap,defaultKeymap,undo,redo,indentWithTab} from '@codemirror/commands'
import {syntaxHighlighting,defaultHighlightStyle} from '@codemirror/language'
import {markdown} from '@codemirror/lang-markdown'
import {oneDark} from '@codemirror/theme-one-dark'
import {openSearchPanel,searchKeymap} from '@codemirror/search'
import {Quote,List,ListOrdered,ListTodo,Code, Sigma,Table,Minus,Bold,Italic,Strikethrough,Underline,CodeXml,Link,Highlighter,Superscript,Subscript,RemoveFormatting,createElement} from 'lucide'

const menu=document.querySelector('#formatMenu')
const parent=document.querySelector('#editor')
const visuals=new Compartment()
const rows=[
  [['T','正文'],...[1,2,3,4,5,6].map(n=>['H'+n,'标题 '+n])],
  [[Quote,'引用'],[List,'无序列表'],[ListOrdered,'有序列表'],[ListTodo,'任务列表'],[Code,'代码块'],[Sigma,'数学公式'],[Table,'表格'],[Minus,'分隔线']],
  [[Bold,'粗体'],[Italic,'斜体'],[Strikethrough,'删除线'],[Underline,'下划线'],[CodeXml,'行内代码'],[Link,'链接'],[Highlighter,'高亮'],[Superscript,'上标'],[Subscript,'下标'],[RemoveFormatting,'清除格式']],
  [['撤销','撤销'],['重做','重做'],['剪切','剪切'],['复制','复制'],['粘贴','粘贴'],['全选','全选']]
]
const prefixes=['','# ','## ','### ','#### ','##### ','###### ','> ','- ','1. ','- [ ] ']
const wrappers=[['**','**'],['*','*'],['~~','~~'],['<u>','</u>'],['`','`'],['[','](https://)'],['<mark>','</mark>'],['<sup>','</sup>'],['<sub>','</sub>']]
const leading=/^(\s*)(?:#{1,6} |> |[-+*] (?:\[[ xX]\] )?|\d+\. )/
const strip=text=>text.replace(/<\/?(?:u|sup|sub|mark)>/gi,'').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replace(/(\*\*|~~|__|`|\*|_)(.+?)\1/g,'$2')
const look=p=>[p.numbers?lineNumbers():[],p.palette==='dark'?oneDark:syntaxHighlighting(defaultHighlightStyle)]
const words={'Find':'查找','next':'下一个','previous':'上一个','all':'全部','match case':'区分大小写','regexp':'正则表达式','by word':'全词匹配','replace':'替换','replace all':'全部替换','Replace':'替换','close':'关闭'}
export function createWriter({change,scroll,send,notify}){
  let view,file,focusAfterPaste,visible=false
  function load(next,prefs){
    if(file&&view&&visible){file.state=view.state;file.editorY=view.scrollDOM.scrollTop}
    file=next
    visible=next.view!=='preview'
    if(!visible){menu.hidden=true;return}
    const state=next.state?.doc.toString()===next.text?next.state:EditorState.create({
      doc:next.text,extensions:[visuals.of(look(prefs)),EditorState.phrases.of(words),history(),EditorView.lineWrapping,
        drawSelection(),highlightActiveLine(),next.markdown?markdown():[],
        keymap.of([...historyKeymap,...defaultKeymap,indentWithTab,...searchKeymap]),
        EditorView.updateListener.of(u=>{if(u.docChanged)change(u.state.doc.toString())})]})
    if(!view){
      view=new EditorView({state,parent})
      view.scrollDOM.addEventListener('scroll',()=>scroll(view.scrollDOM))
      view.contentDOM.addEventListener('contextmenu',e=>{
        e.preventDefault()
        const at=view.posAtCoords({x:e.clientX,y:e.clientY})
        const {from,to}=view.state.selection.main
        if(at!=null&&(from===to||at<from||at>to))view.dispatch({selection:{anchor:at}})
        popup(e)
      })
    }else view.setState(state)
    configure(prefs)
    const top=next.editorY
    requestAnimationFrame(()=>{if(file===next&&visible){
      view.requestMeasure()
      view.scrollDOM.scrollTop=top??(next.pos||0)*(view.scrollDOM.scrollHeight-view.scrollDOM.clientHeight)
    }})
  }
  function configure(prefs){if(view)view.dispatch({effects:visuals.reconfigure(look(prefs))})}
  function locate(line,selected='',place=0){
    const d=view.state.doc,l=d.line(Math.min(d.lines,Math.max(1,line+1)))
    let from=l.from+Math.min(l.length,place),to=from
    if(selected){
      let at=d.toString().indexOf(selected,l.from)
      if(at<0)at=d.toString().indexOf(selected)
      if(at>=0){from=at;to=at+selected.length}
    }
    view.dispatch({selection:{anchor:from,head:to},effects:EditorView.scrollIntoView(from,{y:'center'})})
    view.focus()
  }
  function popup(e){
    menu.hidden=false
    menu.style.left=Math.max(4,Math.min(innerWidth-menu.offsetWidth-6,e.clientX))+'px'
    menu.style.top=Math.max(4,Math.min(innerHeight-menu.offsetHeight-6,e.clientY))+'px'
    menu.style.right='auto'
  }
  function format(i){
    menu.hidden=true
    view.focus()
    const {doc,selection}=view.state
    let {from,to}=selection.main,text=doc.sliceString(from,to)
    let value=text,a=0,b
    if(i<11){
      const first=doc.lineAt(from),last=doc.lineAt(Math.max(from,to-1))
      from=first.from;to=last.to
      const lines=doc.sliceString(from,to).split('\n')
      const toggle=i>0&&lines.every(l=>l.trimStart().startsWith(prefixes[i])&&!(i===8&&/^\s*- \[[ xX]\]/.test(l)))
      value=lines.map((l,n)=>{
        const prefix=toggle?'':i===9?(n+1)+'. ':prefixes[i]
        const plain=l.replace(leading,'$1')
        return plain.replace(/^\s*/,s=>s+prefix)
      }).join('\n')
      a=b=value.length
    }else if(i<=14){
      const before=from&&doc.sliceString(from-1,from)!=='\n'?'\n\n':''
      const block=[['```\n',text||'代码','\n```'],['$$\n',text||'E = mc^2','\n$$'],['| ',text||'列一',' | 列二 |\n| --- | --- |\n| 内容 | 内容 |'],['\n---\n','','']][i-11]
      value=before+block.join('')+'\n\n'
      a=before.length+block[0].length;b=a+block[1].length
    }else if(i<=23){
      const [left,right]=wrappers[i-15]
      if(i!==20&&text.length>=left.length+right.length&&text.startsWith(left)&&text.endsWith(right)){
        value=text.slice(left.length,-right.length)
      }else if(i!==20&&from>=left.length&&doc.sliceString(from-left.length,from)===left&&doc.sliceString(to,to+right.length)===right){
        from-=left.length;to+=right.length
      }else{
        const inner=text||(i===20?'链接文字':'文本')
        value=left+inner+right
        a=left.length;b=a+inner.length
        if(i===20){a=b+2;b=a+8}
      }
    }else if(i===24){
      const l=doc.lineAt(from)
      if(from===to){from=l.from;to=l.to;text=l.text}
      for(const [left,right] of wrappers)if(from>=left.length&&doc.sliceString(from-left.length,from)===left&&doc.sliceString(to,to+right.length)===right){from-=left.length;to+=right.length}
      value=text.split('\n').map(s=>strip(s.replace(leading,'$1'))).join('\n')
    }else if(i===25)return undo(view)
    else if(i===26)return redo(view)
    else if(i===27||i===28){
      if(!text)return
      send('copy',{text})
      if(i===28)return
      value=''
    }else if(i===29){focusAfterPaste={file,doc};send('paste');return}
    else if(i===30){view.dispatch({selection:{anchor:0,head:doc.length}});return}
    view.dispatch({changes:{from,to,insert:value},selection:{anchor:from+a,head:from+(b??value.length)},scrollIntoView:true,userEvent:'input.format'})
  }
  let index=0
  for(const row of rows){
    const group=document.createElement('div')
    for(const [glyph,title] of row){
      const el=document.createElement('button'),i=index++
      el.title=title;el.ariaLabel=title
      if(typeof glyph==='string')el.textContent=glyph
      else el.append(createElement(glyph))
      el.onmousedown=e=>e.preventDefault()
      el.onclick=()=>format(i)
      group.append(el)
    }
    menu.append(group)
  }
  document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))menu.hidden=true})
  window.addEventListener('blur',()=>menu.hidden=true)
  return {load,configure,locate,popup,format,focus:()=>view?.focus(),search:()=>openSearchPanel(view),
    get lineCount(){return view?.state.doc.lines||1},
    get scroller(){return view?.scrollDOM},
    paste:text=>{
      if(focusAfterPaste?.file===file&&focusAfterPaste.doc===view.state.doc)view.dispatch(view.state.replaceSelection(text))
      else notify('光标位置已改变，请重新粘贴')
      focusAfterPaste=null
    }}
}
