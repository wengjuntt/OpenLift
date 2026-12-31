import {build} from 'esbuild'
import fs from 'node:fs'
const dest=process.argv[2]
await build({entryPoints:['src/app.js'],bundle:true,minify:true,target:['chrome115','safari16'],loader:{'.md':'text'},outfile:dest+'/reader/app.js'})
for(const pkg of Object.keys(JSON.parse(fs.readFileSync('package-lock.json')).packages)){
  if(!pkg||!fs.existsSync(pkg))continue
  const license=fs.readdirSync(pkg).find(n=>/^licen[sc]e(\.md|\.txt)?$/i.test(n))
  if(license&&fs.statSync(pkg+'/'+license).isFile())fs.copyFileSync(pkg+'/'+license,dest+'/licenses/'+pkg.slice(13).replaceAll('/','-')+'.txt')
}
