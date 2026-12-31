import {expect, it, vi} from 'vitest'
import {scanLabel, estimateByName, hasKey, recognize, setKey} from './aiProvider'
import {vision} from './visionConfig'
import {fromPhone} from './photo'
import {saveBackup} from './backupFile'

const mock = vi.hoisted(() => ({
  post: vi.fn(), take: vi.fn(), choose: vi.fn(), save:vi.fn(),
  storage: { get:vi.fn(), set:vi.fn(), remove:vi.fn() },
}))
vi.mock('@capacitor/core',()=>({
  Capacitor:{isNativePlatform:()=>true}, CapacitorHttp:{post:mock.post},
  registerPlugin:(name:string)=>name==='BackupFile'?{save:mock.save}:undefined,
}))
vi.mock('@capacitor/preferences',()=>({Preferences:mock.storage}))
vi.mock('@capacitor/camera',()=>({
  Camera:{takePhoto:mock.take,chooseFromGallery:mock.choose},
  CameraErrorCode:{TakePhotoCancelled:'cancel', ChooseMediaCancelled:'skip'},
  MediaTypeSelection:{Photo:0},
}))

it('手机导出区分已保存、取消与写入失败',async ()=>{
  mock.save.mockResolvedValueOnce({saved:true}).mockResolvedValueOnce({saved:false}).mockRejectedValueOnce(Error('storage'))
  expect(await saveBackup('餐记.json','{}')).toContain('已保存')
  expect(mock.save).toHaveBeenCalledWith({filename:'餐记.json',text:'{}'})
  expect(await saveBackup('餐记.json','{}')).toContain('取消')
  await expect(saveBackup('餐记.json','{}')).rejects.toThrow('storage')
})
it('模拟原生调用，携带本地密钥、压缩图片和 60 秒超时',async ()=>{
  const key=crypto.randomUUID()
  await setKey(key)
  expect(mock.storage.set).toHaveBeenCalledWith({key:'zhipu-api-key',value:key})
  mock.storage.get.mockResolvedValue({value:key})
  expect(await hasKey()).toBe(true)
  const content=JSON.stringify({foods:[
    {name:'蛋',grams:50,protein:6,carbs:0,fat:5,kcal:69,confidence:'中'},
  ],note:''})
  mock.post.mockResolvedValue({status:200,data:{choices:[{message:{content}}]}})
  const result=await recognize('image',new AbortController().signal,vi.fn(),{model:'glm-5.4',hint:'煎豆腐',paid:true})
  expect(result.foods[0].kcal).toBe(69)
  expect(mock.post).toHaveBeenCalledOnce()
  expect(mock.post.mock.calls[0][0]).toMatchObject({
    url:vision.endpoint,headers:{Authorization:'Bearer '+key},connectTimeout:60000,readTimeout:60000,
    data:{model:'glm-5.4',thinking:{type:'enabled'}},
  })
  expect(mock.post.mock.calls[0][0].data.messages[0].content[0].image_url.url).toBe('image')
  const textEst = await estimateByName('半截玉米', undefined, new AbortController().signal, vi.fn())
  expect(textEst.food).toMatchObject({name:'半截玉米', grams:50, source:'manual'})
  expect(mock.post).toHaveBeenCalledTimes(2)
  expect(mock.post.mock.calls[1][0]).toMatchObject({
    url:vision.endpoint, headers:{Authorization:'Bearer '+key}, connectTimeout:60000, readTimeout:60000,
    data:{model:'glm-4-air-250414'},
  })
  expect(typeof mock.post.mock.calls[1][0].data.messages[0].content).toBe('string')
  const label=JSON.stringify({name:'牛奶',amount:100,unit:'ml',protein:3.2,carbs:5,fat:3.6})
  mock.post.mockResolvedValueOnce({status:200,data:{choices:[{message:{content:label}}]}})
  expect(await scanLabel('label-photo','glm-4.6v-flash',false,new AbortController().signal,vi.fn())).toMatchObject({unit:'ml',grams:100})
  const input=mock.post.mock.calls[2][0].data.messages[0].content
  expect(input[0].image_url.url).toBe('label-photo')
  expect(input[1].text).toContain('营养成分表')
  await setKey('')
  expect(mock.storage.remove).toHaveBeenCalledOnce()
})
it('模拟拍照、相册和用户取消选图',async ()=>{
  mock.take.mockResolvedValue({webPath:'data:image/jpeg;base64,/9j/AAAA'})
  mock.choose.mockResolvedValueOnce({results:[{webPath:'data:image/jpeg;base64,/9j/AAAA'}]})
    .mockRejectedValueOnce({code:'skip'})
  expect((await fromPhone(true))?.size).toBeGreaterThan(0)
  expect((await fromPhone(false))?.size).toBeGreaterThan(0)
  expect(await fromPhone(false)).toBeUndefined()
})
