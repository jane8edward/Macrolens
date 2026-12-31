import { expect, test } from '@playwright/test'

test('模拟 Android 插件，独立密钥、拍照、相册、识图、导出和移除', async ({page,context,browser}) => {
  const errors:string[] = []
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await context.route('**/*',route=>{
    const url = new URL(route.request().url())
    if (url.origin!=='http://127.0.0.1:5173'||url.pathname.startsWith('/api/')) {
      errors.push(url.pathname)
      return route.abort()
    }
    return route.continue()
  })
  const mockAndroid=()=>{
    const methods = {
      Preferences:['set','get','remove'], Camera:['takePhoto','chooseFromGallery'],
      CapacitorHttp:['post'], BackupFile:['save'],
    }
    Object.assign(window, { androidBridge:{}, Capacitor:{
      PluginHeaders:Object.entries(methods).map(([name,items])=>({
        name,methods:items.map(name=>({name,rtype:'promise'})),
      })),
      nativePromise:async (plugin:string,method:string,data:Record<string,string>)=>{
        const key = 'test:device'
        switch (plugin+'.'+method) {
          case 'Preferences.get':return {value:localStorage.getItem(key)}
          case 'Preferences.set':localStorage.setItem(key,data.value); return
          case 'Preferences.remove':localStorage.removeItem(key); return
          case 'Camera.takePhoto':sessionStorage.setItem('took','1');return {webPath:'/bowl.png'}
          case 'Camera.chooseFromGallery':sessionStorage.setItem('picked','1');return {results:[{webPath:'/bowl.png'}]}
          case 'CapacitorHttp.post':
            if (new URL(data.url).origin!=='https://open.bigmodel.cn'||!localStorage.getItem(key)) throw Error('request')
            return {status:200,data:{choices:[{message:{content:JSON.stringify({
              foods:[{name:'煎豆腐',grams:100,protein:10,carbs:4,fat:6,kcal:110,confidence:'中'}],note:'',
            })}}]}}
          case 'BackupFile.save':
            if (data.text.includes(localStorage.getItem(key)!) || !data.filename.endsWith('.json') ||
                JSON.parse(data.text).meals[0].foods[0].name!=='煎豆腐') throw Error('backup')
            return {saved:true}
          default:throw Error('unexpected native method')
        }
      },
    }})
  }
  await context.addInitScript(mockAndroid)
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
  async function shot(name:string) {
    expect(page.viewportSize()).toEqual({width:390,height:844})
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390)
    await page.screenshot({path:'docs/m5/'+name+'.png',animations:'disabled'})
  }
  await page.goto('/')
  await click('设置')
  await expect(page.getByText('未配置',{exact:true})).toBeVisible()
  await page.getByLabel('智谱 API Key').fill(crypto.randomUUID())
  await click('保存密钥')
  await expect(page.getByText('已配置',{exact:true})).toBeVisible()
  await page.reload()
  await click('设置')
  await expect(page.getByText('已配置',{exact:true})).toBeVisible()
  await page.locator('.key-panel').evaluate(el=>el.scrollIntoView({block:'center'}))
  await shot('device-key')
  const other=await browser.newPage({viewport:{width:390,height:844}})
  await other.addInitScript(mockAndroid)
  await other.goto('http://127.0.0.1:5173/')
  await other.getByRole('button',{name:'设置',exact:true}).click()
  await expect(other.getByText('未配置',{exact:true})).toBeVisible()
  await other.close()
  await click('4.6V-Flash 免费')
  await click('返回首页')
  await click('记饮食')
  await click('午餐')
  await click('识别食物照片')
  await expect(page.getByRole('button',{name:'拍照',exact:true})).toBeVisible()
  await shot('camera')
  await click('拍照')
  await expect(page.getByAltText('待识别照片')).toBeVisible()
  await click('删除照片')
  await click('识别食物照片')
  await click('从相册选图')
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem('picked'))).toBe('1')
  expect(await page.evaluate(()=>sessionStorage.getItem('took'))).toBe('1')
  await expect(page.getByAltText('待识别照片')).toBeVisible()
  await shot('check')
  await click('发送')
  await expect(page.locator('.food-card input')).toHaveCount(0)
  await expect(page.locator('.summary-name dd')).toHaveText('煎豆腐')
  await click('编辑食物 1')
  const fat=page.getByLabel('脂肪 (g)')
  await fat.fill('12')
  await expect(page.locator('.portion-energy b')).toHaveText('164 千卡')
  expect(await page.evaluate(()=>window.__handleNativeBack?.())).toBe(true)
  await expect(page.locator('.nutrition-editor')).toHaveCount(0)
  await expect(page.locator('.food-summary')).toContainText('110 kcal')
  await click('编辑食物 1')
  await expect(fat).toHaveValue('6')
  await click('取消编辑')
  await click('保存这一餐')
  await expect(page.locator('.meal-record')).toHaveCount(1)
  await click('设置')
  await click('导出备份')
  await expect(page.getByText('备份已保存到所选位置。')).toBeVisible()
  await click('移除密钥')
  await expect(page.getByText('未配置',{exact:true})).toBeVisible()
  await page.reload()
  await click('设置')
  await expect(page.getByText('未配置',{exact:true})).toBeVisible()
  expect(errors).toEqual([])
})
