import {expect, it, vi} from 'vitest'
import {createServer} from 'vite'
import {mkdtemp,unlink,rmdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {visionGateway} from '../server/vision'
import {vision} from './visionConfig'

it('在隔离的 Vite 服务上设置、转发、移除测试密钥，拒绝跨站请求',async ()=>{
  const root=await mkdtemp(join(tmpdir(),'meal-gateway-'))
  const server=await createServer({
    configFile:false,root,plugins:[visionGateway()],logLevel:'silent',
    server:{host:'127.0.0.1',port:0,watch:null,hmr:false},
    optimizeDeps:{noDiscovery:true},appType:'custom',
  })
  try {
    await server.listen()
    const address=server.httpServer!.address()
    if (!address || typeof address === 'string') throw Error('no address')
    const base='http://127.0.0.1:'+address.port
    const localFetch=globalThis.fetch
    const call=(path:string,payload:object,origin=base)=>localFetch(base+'/api/vision/'+path,{
      method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify(payload),
    })
    const key=crypto.randomUUID()
    const upstream=vi.fn(async (url:string,opts:RequestInit)=>{
      expect(url).toBe(vision.endpoint)
      expect(opts.headers).toMatchObject({Authorization:'Bearer '+key})
      return Response.json({choices:[{message:{content:'model output'}}]})
    })
    vi.stubGlobal('fetch',upstream)
    expect((await call('key',{key},'https://example.com')).status).toBe(403)
    expect(await (await call('status',{})).json()).toEqual({ready:false})
    expect(await (await call('key',{key})).json()).toEqual({ready:true})
    expect(await (await call('status',{})).json()).toEqual({ready:true})
    const paid={image:'data:image/jpeg;base64,/9j/AAAA',model:'glm-5.4',hint:'煎豆腐'}
    expect(await (await call('recognize',paid)).json()).toEqual({error:'invalid'})
    expect(await (await call('recognize',{...paid,model:'other',paid:true})).json()).toEqual({error:'invalid'})
    expect(upstream).not.toHaveBeenCalled()
    expect(await (await call('recognize',{...paid,paid:true})).json()).toEqual({content:'model output'})
    const body=JSON.parse(String(upstream.mock.calls[0][1].body))
    expect(body).toMatchObject({model:'glm-5.4',thinking:{type:'enabled'},max_tokens:3072})
    expect(body.messages[0].content[1].text).toContain('煎豆腐')
    expect(body.messages[0].content[1].text).not.toContain('鸡胸肉')
    const correction = {...paid,paid:true,hint:'少油',corrections:[
      {name:'煎豆腐',reestimate:true,grams:120},{name:'米饭',reestimate:false},
    ]}
    expect(await (await call('recognize',{...correction,corrections:[]})).json()).toEqual({error:'invalid'})
    expect(await (await call('recognize',{...correction,paid:false})).json()).toEqual({error:'invalid'})
    await call('recognize',correction)
    const content=JSON.parse(String(upstream.mock.calls[1][1].body)).messages[0].content
    expect(content[0].image_url.url).toBe(paid.image)
    expect(content[1].text).toContain('"name":"煎豆腐","grams":120')
    expect(content[1].text).toContain('米饭')
    expect(content[1].text).toContain('少油')
    expect(await (await call('recognize',{image:'data:image/jpeg;base64,/9j/AAAA'})).json())
      .toEqual({content:'model output'})
    expect(upstream).toHaveBeenCalledTimes(3)
    expect(JSON.parse(String(upstream.mock.calls[2][1].body)).model).toBe('glm-4.6v-flash')
    expect(await (await call('estimate',{name:''})).json()).toEqual({error:'invalid'})
    expect(await (await call('estimate',{name:'半截玉米'})).json()).toEqual({content:'model output'})
    expect(upstream).toHaveBeenCalledTimes(4)
    const textReq = JSON.parse(String(upstream.mock.calls[3][1].body))
    expect(textReq).toMatchObject({model:'glm-4-air-250414'})
    expect(typeof textReq.messages[0].content).toBe('string')
    expect(textReq.messages[0].content).toContain('半截玉米')
    expect(textReq.messages[0].content).toContain('50 克')
    const description = {image:'',hint:'1 个汉堡，1 杯牛奶',model:'glm-4.6v-flash'}
    expect(await (await call('recognize',{...description,hint:'  '})).json()).toEqual({error:'invalid'})
    expect(await (await call('recognize',{...description,hint:'饭'.repeat(501)})).json()).toEqual({error:'invalid'})
    expect(await (await call('recognize',description)).json()).toEqual({content:'model output'})
    const mealReq = JSON.parse(String(upstream.mock.calls[4][1].body))
    expect(mealReq.model).toBe(description.model)
    expect(typeof mealReq.messages[0].content).toBe('string')
    expect(mealReq.messages[0].content).toContain(description.hint)
    expect(mealReq.messages[0].content).not.toContain('image_url')
    expect(await (await call('label',paid)).json()).toEqual({error:'invalid'})
    expect(await (await call('label',{...paid,image:'',hint:'',paid:true})).json()).toEqual({error:'invalid'})
    await call('label',{image:paid.image,model:paid.model,paid:true})
    const labelRequest=JSON.parse(String(upstream.mock.calls[5][1].body))
    expect(labelRequest.messages[0].content[0].image_url.url).toBe(paid.image)
    expect(labelRequest.messages[0].content[1].text).toContain('营养成分表')
    expect(await (await call('key',{key:''})).json()).toEqual({ready:false})
    expect(await (await call('status',{})).json()).toEqual({ready:false})
  } finally {
    vi.unstubAllGlobals()
    await server.close()
    await unlink(join(root,'.env.local')).catch(()=>{})
    await rmdir(root).catch(()=>{})
  }
},15000)
