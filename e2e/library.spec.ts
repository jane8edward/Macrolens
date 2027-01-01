import { expect, test as base, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const today='2026-12-30'
const test=base.extend<{guard:void}>({
  guard:[async({page},use)=>{
    const errors:string[]=[]
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    page.on('pageerror',e=>errors.push(e.message))
    page.on('response',r=>{if(r.status()>=400)errors.push(r.url())})
    await page.route('**/*',async r=>{
      const url=new URL(r.request().url())
      if(url.pathname==='/api/vision/status')return r.fulfill({json:{ready:true}})
      if(url.origin!=='http://127.0.0.1:5173'||url.pathname.startsWith('/api/')) {
        errors.push(url.pathname)
        return r.abort()
      }
      return r.continue()
    })
    await page.clock.setFixedTime(new Date(today+'T15:00:00+08:00'))
    await page.goto('/')
    await expect(page.getByText('暂无饮食记录')).toBeVisible()
    await use()
    expect(errors).toEqual([])
  },{auto:true}],
})
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true})
const click=(page:Page,name:string)=>button(page,name).click()
async function shot(page:Page,name:string) {
  expect(page.viewportSize()).toEqual({width:390,height:844})
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390)
  await page.screenshot({path:'docs/library/'+name+'.png',animations:'disabled'})
}
async function upload(page:Page,buffer:Buffer) {
  const choose=page.waitForEvent('filechooser')
  await click(page,'导入备份')
  await (await choose).setFiles({name:'餐记.json',mimeType:'application/json',buffer})
}
const sheet=(page:Page)=>page.locator('.nutrition-editor')
async function fill(page:Page,values:string[]) {
  const inputs=sheet(page).getByRole('textbox')
  for (const [i,v] of values.entries()) await inputs.nth(i).fill(v)
}
async function openLibrary(page:Page) {
  await click(page,'记饮食')
  await click(page,'早餐')
  await click(page,'自定义')
}
async function makeFood(page:Page,values:string[]) {
  await click(page,'新增食物')
  await fill(page,values)
  await click(page,'保存到食物库')
  await expect(sheet(page)).toHaveCount(0)
}
async function chooseLabel(page:Page,camera=false) {
  await click(page,'识别营养成分表')
  const chooser=page.waitForEvent('filechooser')
  await click(page,camera?'拍照':'从相册选图')
  const file=await chooser
  expect(await file.element().getAttribute('capture')).toBe(camera?'environment':null)
  const data=await page.evaluate(()=>{
    const c=document.createElement('canvas')
    c.width=1500;c.height=1080
    const g=c.getContext('2d')!
    g.fillStyle='white';g.fillRect(0,0,1500,1080)
    g.fillStyle='black';g.font='bold 80px sans-serif';g.fillText('纯牛奶   营养成分表',110,135)
    g.font='56px sans-serif'
    for(const [i,words] of [['项目','每 100 毫升','NRV%'],['蛋白质','3.2 g','5%'],['脂肪','3.6 g','6%'],['碳水化合物','4.8 g','2%']].entries()){
      g.fillRect(110,208+i*195,1270,4)
      words.forEach((word,k)=>g.fillText(word,[120,650,1150][k],336+i*195))
    }
    return c.toDataURL('image/png').split(',')[1]
  })
  await file.setFiles({name:'成分表.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')})
  await expect(page.getByAltText('待识别的营养成分表')).toBeVisible()
}

test('食物库新增、搜索、编辑、删除，选用后的份量与原记录互相独立',async({page})=>{
  await openLibrary(page)
  await click(page,'新增食物')
  await click(page,'取消编辑')
  await expect(page.locator('.food-card')).toHaveCount(0)
  await makeFood(page,['鸡胸肉','150','45','0','5'])
  await makeFood(page,['乳清蛋白粉','30','24','2','1'])
  await click(page,'新增食物')
  await click(page,'毫升 (ml)')
  await click(page,'每 100 毫升')
  await fill(page,['纯牛奶','250','3.2','4.8','3.6'])
  await expect(page.locator('.portion-energy b')).toHaveText('161 千卡')
  await click(page,'保存到食物库')
  await expect(button(page,'添加纯牛奶')).toContainText('250 毫升')
  await expect(page.locator('.food-card')).toHaveCount(0)
  await shot(page,'library')
  await page.getByRole('searchbox').fill('蛋白')
  await expect(page.locator('.recent-name')).toHaveText(['乳清蛋白粉'])
  await page.getByRole('searchbox').fill('')
  await click(page,'新增食物')
  await fill(page,['纯 牛奶','250','8','12','9'])
  await click(page,'保存到食物库')
  await expect(page.getByRole('alert')).toContainText('同名')
  await click(page,'取消编辑')
  await click(page,'添加纯牛奶')
  await expect(button(page,'已选纯牛奶')).toBeDisabled()
  await click(page,'编辑食物 1')
  await page.getByLabel('容量 (ml)').fill('125')
  await click(page,'应用修改')
  await expect(page.locator('.food-summary dd')).toHaveText(['纯牛奶','125 ml','4 g','6 g','4.5 g','80.5 kcal'])
  await click(page,'晚餐')
  await expect(button(page,'已选纯牛奶')).toContainText('125 毫升')
  await click(page,'添加乳清蛋白粉')
  await click(page,'保存这一餐')
  await expect(page.locator('.food-label')).toHaveText(['纯牛奶 125 毫升','乳清蛋白粉 30 克'])
  await expect(page.locator('.metrics b')).toHaveText(['8','28','5.5'])
  await page.reload()
  await openLibrary(page)
  await expect(button(page,'添加纯牛奶')).toContainText('250 毫升')
  await click(page,'管理')
  await shot(page,'manage')
  await click(page,'编辑纯牛奶')
  await page.getByLabel('食物名称').fill('早餐奶')
  await click(page,'保存到食物库')
  await click(page,'删除早餐奶')
  await click(page,'取消')
  await click(page,'删除早餐奶')
  await click(page,'确认删除')
  await expect(button(page,'删除早餐奶')).toHaveCount(0)
  await click(page,'完成')
  await click(page,'返回')
  await expect(page.locator('.food-label').first()).toHaveText('纯牛奶 125 毫升')
  await click(page,'记饮食')
  await expect(button(page,'添加纯牛奶')).toContainText('125 毫升')
})

test('成分表由用户确认才上传，核对每百毫升、改默认份量、保存，单独备份恢复',async({page})=>{
  let calls=0
  await page.route('**/api/vision/label',r=>{
    const body=r.request().postDataJSON()
    expect(body).toMatchObject({model:'glm-5.4',hint:'',paid:true})
    expect(body.image.startsWith('data:image/jpeg;base64,')).toBe(true)
    calls++
    return r.fulfill({json:{content:JSON.stringify({name:'纯牛奶',unit:'ml',amount:100,protein:3.2,carbs:4.8,fat:3.6})}})
  })
  await openLibrary(page)
  await click(page,'新增食物')
  await chooseLabel(page)
  expect(calls).toBe(0)
  expect(await page.getByAltText('待识别的营养成分表').evaluate(el=>(el as HTMLImageElement).naturalWidth)).toBe(1024)
  await shot(page,'label')
  await click(page,'开始识别')
  await expect(page.getByLabel('食物名称')).toHaveValue('纯牛奶')
  await expect(button(page,'每 100 毫升')).toHaveAttribute('aria-pressed','true')
  await page.getByLabel('默认份量 (ml)').fill('250')
  await page.getByLabel('食物名称').fill('每日鲜牛奶')
  await expect(page.locator('.portion-energy b')).toHaveText('161 千卡')
  await page.getByText('核对原图').click()
  await expect(page.getByAltText('营养成分表原图')).toBeVisible()
  await page.getByText('核对原图').click()
  await expect(button(page,'估计含量')).toHaveCount(0)
  await shot(page,'scanned')
  await click(page,'保存到食物库')
  await expect(button(page,'添加每日鲜牛奶')).toBeVisible()
  await click(page,'返回')
  await expect(page.getByText('暂无饮食记录')).toBeVisible()
  await click(page,'设置')
  const pending=page.waitForEvent('download')
  await click(page,'导出备份')
  const json=await readFile(await (await pending).path())
  const backup=JSON.parse(json.toString())
  expect(backup.library[0].food).toMatchObject({name:'每日鲜牛奶',unit:'ml',grams:250,protein:8})
  expect(backup.meals).toHaveLength(0)
  expect(json.toString()).not.toContain('data:image')
  await upload(page,json)
  await expect(button(page,'确认导入')).toBeDisabled()
  await click(page,'取消')
  await click(page,'返回首页')
  await openLibrary(page)
  await click(page,'管理')
  await click(page,'删除每日鲜牛奶')
  await click(page,'确认删除')
  await click(page,'返回')
  await click(page,'设置')
  await upload(page,json)
  await expect(page.getByText(/自定义食物将新增 1 种/)).toBeVisible()
  await click(page,'确认导入')
  await expect(page.getByText(/自定义食物新增 1 种/)).toBeVisible()
  await page.reload()
  await openLibrary(page)
  await expect(button(page,'添加每日鲜牛奶')).toContainText('250 毫升')
  expect(calls).toBe(1)
})

test('收藏识别结果不上传附加数据，取消不收藏，放弃整餐仍保留独立的食物',async({page})=>{
  let calls=0
  await page.route('**/api/vision/recognize',r=>{
    calls++
    return r.fulfill({json:{content:JSON.stringify({foods:[
      {name:'鸡胸肉',grams:150,protein:45,carbs:0,fat:5,kcal:225,confidence:'高'}
    ],note:''})}})
  })
  await click(page,'记饮食')
  await page.getByLabel('饮食描述').fill('鸡胸肉')
  await click(page,'发送')
  await click(page,'编辑食物 1')
  await page.getByLabel('存入自定义食物').check()
  await click(page,'取消编辑')
  await click(page,'编辑食物 1')
  await page.getByLabel('存入自定义食物').check()
  await shot(page,'favorite')
  await click(page,'应用修改')
  await expect(page.getByText('已存入自定义食物')).toBeVisible()
  await click(page,'返回')
  await click(page,'放弃')
  await expect(page.getByLabel('饮食描述')).toHaveValue('鸡胸肉')
  await click(page,'自定义')
  await click(page,'添加鸡胸肉')
  await expect(page.locator('.food-summary dd')).toHaveText(['鸡胸肉','150 g','45 g','0 g','5 g','225 kcal'])
  await page.getByLabel('饮食描述').fill('')
  await click(page,'保存这一餐')
  await expect(page.locator('.meal-record')).toHaveCount(1)
  expect(calls).toBe(1)
})

test('窄屏拍照，读不清时保留手填，按名称估算后保存食物，复用无额外请求',async({page})=>{
  await page.setViewportSize({width:320,height:640})
  let estimates=0,photos=0
  await page.route('**/api/vision/label',r=>{
    photos++
    expect(r.request().postDataJSON().paid).toBe(false)
    return r.fulfill({json:{content:'null'}})
  })
  await page.route('**/api/vision/estimate',r=>{
    estimates++
    expect(r.request().postDataJSON()).toEqual({name:'巧克力蛋白粉',grams:30})
    return r.fulfill({json:{content:JSON.stringify({foods:[
      {name:'巧克力蛋白粉',grams:30,protein:24,carbs:2,fat:1,kcal:113,confidence:'中'}
    ],note:''})}})
  })
  await click(page,'设置')
  await click(page,'4.6V-Flash 免费')
  await click(page,'返回首页')
  await openLibrary(page)
  await click(page,'新增食物')
  await fill(page,['巧克力蛋白粉','30','20','3','2'])
  await chooseLabel(page,true)
  await click(page,'开始识别')
  await expect(page.getByRole('alert')).toContainText('没能读清')
  await click(page,'关闭识别')
  await expect(page.getByLabel('蛋白质 (g)')).toHaveValue('20')
  await click(page,'估计含量')
  await expect(page.getByLabel('蛋白质 (g)')).toHaveValue('24')
  expect(await sheet(page).evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
  await click(page,'保存到食物库')
  await click(page,'添加巧克力蛋白粉')
  await click(page,'保存这一餐')
  await expect(page.locator('.intake')).toHaveText('113')
  expect(photos).toBe(1)
  expect(estimates).toBe(1)
})

test('手动添加时收藏，管理食物库不改变草稿或提前记餐',async({page})=>{
  await openLibrary(page)
  await click(page,'手动录入')
  await fill(page,['高蛋白酸奶','150','10','8','3'])
  await page.getByLabel('存入自定义食物').check()
  await click(page,'确认添加')
  await expect(button(page,'已选高蛋白酸奶')).toBeDisabled()
  await makeFood(page,['苹果','100','0.4','14','0.2'])
  await expect(page.locator('.food-card')).toHaveCount(1)
  await click(page,'管理')
  await click(page,'编辑高蛋白酸奶')
  await page.getByLabel('默认份量 (g)').fill('300')
  await click(page,'保存到食物库')
  await click(page,'完成')
  await expect(page.locator('.food-summary dd')).toHaveText(['高蛋白酸奶','150 g','10 g','8 g','3 g','99 kcal'])
  await click(page,'保存这一餐')
  await expect(page.locator('.meal-record')).toHaveCount(1)
  await openLibrary(page)
  await expect(button(page,'添加高蛋白酸奶')).toContainText('300 克')
})
