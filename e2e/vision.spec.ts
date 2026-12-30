import { expect, test as base, type Page } from '@playwright/test'

const test = base.extend<{guard:void}>({
  guard:[async ({page},use) => {
    const errors:string[]=[]
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    page.on('pageerror',e=>errors.push(e.message))
    page.on('response',r=>{if(r.status()>=400) errors.push(r.url())})
    await page.route('**/*', async route => {
      const url = new URL(route.request().url())
      if (url.origin !== 'http://127.0.0.1:5173' || /vision\/(key|recognize|estimate)/.test(url.pathname)) {
        errors.push('Unexpected request: '+url.pathname)
        return route.abort()
      }
      return route.continue()
    })
    await page.goto('/')
    await expect(page.getByText('暂无饮食记录')).toBeVisible()
    await use()
    expect(errors).toEqual([])
  }, {auto:true}],
})
const click = (page:Page, name:string) => page.getByRole('button',{name,exact:true}).click()
async function shot(page:Page, name:string) {
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390)
  await page.screenshot({path:'docs/m2/'+name+'.png',animations:'disabled'})
}
async function status(page:Page, ready:boolean) {
  await page.route('**/api/vision/status',r=>r.fulfill({json:{ready}}))
}
async function select(page:Page, paid=false) {
  await click(page,'新增午餐')
  await click(page,'拍照识别')
  await expect(page.locator('.capture-meal b')).toHaveText('午餐')
  const selecting = page.waitForEvent('filechooser')
  await click(page,'从相册选图')
  await (await selecting).setFiles('public/bowl.png')
  await expect(page.getByAltText('待识别照片')).toBeVisible()
  if (!paid) await click(page,'4.6V-Flash 免费')
}
const response = JSON.stringify({foods:[
  {name:'鸡胸肉',grams:150,protein:46.5,carbs:0,fat:5.4,kcal:235,confidence:'中'},
  {name:'米饭',grams:100,protein:2.6,carbs:25.9,fat:0.3,kcal:117,confidence:'低'},
],note:'米饭份量根据碗的大小估算。'})

test('四个餐次从底部入口拍照，保存时各自归入选中的餐次',async({page})=>{
  await status(page,true)
  await page.route('**/api/vision/recognize',r=>r.fulfill({json:{content:response}}))
  for (const meal of ['早餐','午餐','晚餐','加餐']) {
    const article=page.getByRole('article',{name:meal,exact:true})
    await click(page,'新增'+meal)
    const current=page.getByRole('button',{name:meal,exact:true})
    await expect(current).toHaveAttribute('aria-pressed','true')
    await click(page,'拍照识别')
    await expect(page.locator('.capture-meal b')).toHaveText(meal)
    await page.locator('input[type=file]').setInputFiles('public/bowl.png')
    await click(page,'4.6V-Flash 免费')
    await click(page,'开始识别')
    await expect(current).toHaveAttribute('aria-pressed','true')
    await expect(page.locator('fieldset')).toHaveCount(2)
    await click(page,'保存这一餐')
    await expect(article.locator('.food-label')).toHaveText(['鸡胸肉 150 克','米饭 100 克'])
  }
  await page.reload()
  await expect(page.locator('.meal-record')).toHaveCount(4)
  await expect(page.locator('.meal')).toHaveCount(4)
  await expect(page.locator('.meal .thumb')).toHaveCount(0)
  await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight))
  const dock=page.locator('.meal-dock')
  await expect(dock).toBeInViewport({ratio:1})
  expect(await page.locator('summary').last().evaluate(el=>el.getBoundingClientRect().bottom))
    .toBeLessThan(await dock.evaluate(el=>el.getBoundingClientRect().top))
})

test('日历补记保留日期、切换后的餐次、选图返回和识别前的手填内容',async({page})=>{
  await status(page,true)
  let calls=0
  await page.route('**/api/vision/recognize',r=>{
    calls++
    expect(JSON.stringify(r.request().postDataJSON())).not.toContain('鲜牛奶')
    return r.fulfill({json:{content:response}})
  })
  await click(page,'前一天')
  const target=await page.locator('.date-picker time').getAttribute('datetime')
  await click(page,'新增早餐')
  await click(page,'加餐')
  const fields=page.locator('fieldset').getByRole('textbox')
  for(const [i,v] of ['鲜牛奶','250','8','12','9'].entries())await fields.nth(i).fill(v)
  await click(page,'拍照识别')
  await click(page,'返回')
  await expect(fields.first()).toHaveValue('鲜牛奶')
  await click(page,'拍照识别')
  await expect(page.locator('.capture-meal b')).toHaveText('加餐')
  await page.locator('input[type=file]').setInputFiles('public/bowl.png')
  await click(page,'4.6V-Flash 免费')
  expect(calls).toBe(0)
  await click(page,'开始识别')
  await expect(page.locator('.draft-note')).toContainText('重复')
  await expect(page.locator('fieldset')).toHaveCount(3)
  await expect(page.getByLabel('食物名称').last()).toHaveValue('鲜牛奶')
  await click(page,'保存这一餐')
  await expect(page.locator('.date-picker time')).toHaveAttribute('datetime',target!)
  await expect(page.getByRole('article',{name:'加餐'}).locator('.food-label')).toHaveText(['鸡胸肉 150 克','米饭 100 克','鲜牛奶 250 克'])
  await expect(page.locator('.macro.protein b')).toHaveText('57.1')
  await click(page,'后一天')
  await expect(page.getByText('暂无饮食记录')).toBeVisible()
  expect(calls).toBe(1)
})

test('新模型只在明确点击后提交，补充食材并核算费用',async ({page})=>{
  await status(page,true)
  const sent: Record<string, unknown>[]=[]
  await page.route('**/api/vision/recognize',route=>{
    sent.push(route.request().postDataJSON())
    return route.fulfill({json:{content:JSON.stringify({foods:[
      {name:'煎豆腐',grams:100,protein:10,carbs:3,fat:9,kcal:133,confidence:'中'},
    ],note:'模拟结果，按说明估算。'}),usage:{input:2000,output:1000,cached:0}}})
  })
  await select(page,true)
  await expect(page.getByRole('button',{name:'GLM-5.4',exact:true})).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('.capture .price-note')).toHaveCount(0)
  await page.getByLabel('食材或做法（选填）').fill('煎豆腐，少油')
  await page.locator('#capture-title').click()
  await expect(page.getByRole('button',{name:'开始识别',exact:true})).toBeInViewport({ratio:1})
  await expect(page.getByRole('button',{name:'付费识别'})).toHaveCount(0)
  await shot(page,'paid-preview')
  expect(sent).toHaveLength(0)
  await click(page,'开始识别')
  await expect(page.getByText(/估算 ¥0.0440/)).toBeVisible()
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({model:'glm-5.4',paid:true,hint:'煎豆腐，少油'})
  await expect(page.getByLabel('食物名称')).toHaveValue('煎豆腐')
})
test('设置切回免费，刷新后保留并发送免费模型名',async ({page})=>{
  await status(page,true)
  let payload
  await page.route('**/api/vision/recognize',route=>{
    payload=route.request().postDataJSON()
    return route.fulfill({json:{content:response}})
  })
  await click(page,'设置')
  await click(page,'4.6V-Flash 免费')
  await page.reload()
  await select(page,true)
  await expect(page.getByRole('button',{name:'付费识别'})).toHaveCount(0)
  await click(page,'开始识别')
  await expect(page.getByText('核对识别结果')).toBeVisible()
  expect(payload).toMatchObject({model:'glm-4.6v-flash',paid:false,hint:''})
})
test('选图前后不上传，识别重试，改克数、删除、加菜、保存并刷新',async ({page})=>{
  await status(page,true)
  let calls=0, upload=''
  let release!:()=>void
  const wait = new Promise<void>(resolve=>{release=resolve})
  await page.route('**/api/vision/recognize',async route=>{
    calls++
    upload=route.request().postDataJSON().image
    expect(route.request().postDataJSON().model).toBe('glm-4.6v-flash')
    await wait
    await route.fulfill({json:{content:calls===1?'乱码':'```json\n'+response+'\n```'}})
  })
  await select(page)
  expect(calls).toBe(0)
  await shot(page,'preview')
  await click(page,'开始识别')
  await expect(page.getByText('正在识别食物和份量…')).toBeVisible()
  await shot(page,'loading')
  release()
  await expect(page.getByText('核对识别结果')).toBeVisible()
  expect(calls).toBe(2)
  expect(upload.startsWith('data:image/jpeg;base64,')).toBeTruthy()
  expect(await page.evaluate(async src=>{
    const img=new Image(); img.src=src; await img.decode()
    return Math.max(img.naturalWidth,img.naturalHeight)
  },upload)).toBe(1024)
  await expect(page.getByRole('button',{name:'午餐',exact:true})).toHaveAttribute('aria-pressed','true')
  await shot(page,'review')
  const first = page.locator('fieldset').first()
  await first.getByLabel('重量 (g)').fill('100')
  await expect(first.locator('.estimate b')).toHaveText(['31 g','0 g','3.6 g','156.4 kcal'])
  await click(page,'删除食物 2')
  await click(page,'再加一种食物')
  const fields=page.locator('fieldset').last().getByRole('textbox')
  for (const [i,v] of ['米饭','100','3','25','1'].entries()) await fields.nth(i).fill(v)
  await click(page,'保存这一餐')
  await expect(page.getByText('午餐已保存')).toBeVisible()
  await page.reload()
  await expect(page.locator('.macro.protein b')).toHaveText('34')
  await expect(page.locator('.metrics b')).toHaveText(['25','34','4.6'])
  await expect(page.locator('.intake')).toHaveText('277.4')
  await expect(page.locator('.food-label')).toHaveText(['鸡胸肉 100 克','米饭 100 克'])
  await shot(page,'photo-saved')
  await click(page,'编辑午餐')
  const photo=page.getByAltText('餐食缩略图')
  await expect(photo).toHaveJSProperty('naturalWidth',512)
  await click(page,'返回')
  await page.locator('summary').first().click()
  await expect(page.getByText('营养数据为 AI 估算，仅供参考')).toHaveCount(0)
  await expect(page.locator('.meal-list')).not.toContainText('米饭份量根据碗的大小估算')
  await expect(page.locator('details .detail').first()).toBeVisible()
  await click(page,'日历')
  await page.getByRole('button',{name:/蛋白质 34 克/}).click()
  await click(page,'编辑午餐')
  await expect(page.getByAltText('餐食缩略图')).toBeVisible()
})
test('模型拥挤时显示原因，不误报余额，不自动重试',async ({page})=>{
  await status(page,true)
  let calls=0
  await page.route('**/api/vision/recognize',route=>{
    calls++
    return route.fulfill({json:{status:429,code:1305}})
  })
  await select(page)
  await click(page,'开始识别')
  await expect(page.getByRole('alert')).toContainText('1305 · 当前模型访问量过大')
  await expect(page.getByRole('alert')).not.toContainText('额度')
  await shot(page,'model-busy')
  expect(calls).toBe(1)
})
test('重复解析失败后保留照片转手动，取消不保存',async ({page})=>{
  await status(page,true)
  let calls=0
  await page.route('**/api/vision/recognize',route=>{
    calls++
    return route.fulfill({json:{content:'{}'}})
  })
  await select(page)
  await click(page,'开始识别')
  await expect(page.getByRole('alert')).toContainText('两次')
  expect(calls).toBe(2)
  await shot(page,'retry')
  await click(page,'手动录入')
  await expect(page.getByAltText('本餐照片')).toBeVisible()
  await click(page,'返回')
  await expect(page.getByText('暂无饮食记录')).toBeVisible()
})
test('无密钥时不提交，示例不保存，损坏图片可以重选',async ({page})=>{
  await status(page,false)
  await click(page,'新增晚餐')
  await click(page,'拍照识别')
  await expect(page.getByText('还没填写 API Key')).toBeVisible()
  await shot(page,'capture')
  await page.locator('input[type=file]').setInputFiles({name:'bad.jpg',mimeType:'image/jpeg',buffer:Buffer.from('bad')})
  await expect(page.getByRole('alert')).toContainText('无法读取')
  await page.locator('input[type=file]').setInputFiles('public/bowl.png')
  await expect(page.getByAltText('待识别照片')).toBeVisible()
  await expect(page.getByRole('button',{name:'开始识别'})).toHaveCount(0)
  await click(page,'用示例体验')
  await expect(page.getByText('示例数据，不会保存')).toBeVisible()
  await shot(page,'demo')
  await click(page,'结束体验')
  await click(page,'返回')
  await expect(page.getByText('暂无饮食记录')).toBeVisible()
})
test('浏览器设置表单保存、清空和移除，不回显凭据',async ({page})=>{
  await status(page,false)
  const example=crypto.randomUUID()
  let sent=''
  await page.route('**/api/vision/key',route=>{
    sent=route.request().postDataJSON().key
    return route.fulfill({json:{ready:!!sent}})
  })
  await click(page,'新增早餐')
  await click(page,'拍照识别')
  await click(page,'去设置')
  const field=page.getByLabel('智谱 API Key')
  await field.fill(example)
  await click(page,'保存密钥')
  await expect(page.getByText('已配置',{exact:true})).toBeVisible()
  await expect(field).toHaveValue('')
  expect(sent).toBe(example)
  expect(await page.content()).not.toContain(example)
  expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain(example)
  await click(page,'移除密钥')
  await expect(page.getByText('未配置',{exact:true})).toBeVisible()
  expect(sent).toBe('')
})
test('取消识别时不提交也不重试',async ({page})=>{
  await status(page,true)
  let calls=0
  await page.route('**/api/vision/recognize',async route=>{
    calls++
    await new Promise<void>(resolve=>page.once('requestfailed',()=>resolve()))
    await route.abort().catch(()=>{})
  })
  await select(page)
  await click(page,'开始识别')
  await expect.poll(()=>calls).toBe(1)
  await click(page,'返回')
  await expect(page.getByRole('button',{name:'午餐',exact:true})).toHaveAttribute('aria-pressed','true')
  await click(page,'返回')
  await expect(page.getByText('暂无饮食记录')).toBeVisible()
  expect(calls).toBe(1)
})

const wrongMeal = response.replace('鸡胸肉','炖鸡肉')

test('首次识别后直接简化名称，保留重量，不再发起请求',async({page})=>{
  await status(page,true)
  let calls=0
  await page.route('**/api/vision/recognize',r=>{
    calls++
    return r.fulfill({json:{content:response}})
  })
  await select(page,true)
  await click(page,'开始识别')
  await page.getByLabel('食物名称').first().fill('鸡胸')
  await click(page,'直接保存')
  await expect(page.locator('.food-label')).toHaveText(['鸡胸 150 克','米饭 100 克'])
  await expect(page.locator('.macro.protein b')).toHaveText('49.1')
  expect(calls).toBe(1)
})
const tofu = {name:'煎豆腐',grams:100,protein:10,carbs:3,fat:9,kcal:133,confidence:'中'}
const correctedMeal = JSON.stringify({foods:[tofu],note:'按煎豆腐估算，煎制用油量不确定。'})

test('纠正炖鸡肉为煎豆腐，沿用原图且不覆盖其他菜，核对后才保存',async ({page})=>{
  await status(page,true)
  const sent:Record<string,unknown>[]=[]
  await page.route('**/api/vision/recognize',route=>{
    sent.push(route.request().postDataJSON())
    return route.fulfill({json:{content:sent.length===1 ? wrongMeal : correctedMeal,usage:{input:2000,output:1000,cached:0}}})
  })
  await select(page,true)
  await click(page,'开始识别')
  await click(page,'晚餐')
  const first=page.locator('fieldset').first()
  const name=first.getByLabel('食物名称')
  await expect(name).toHaveValue('炖鸡肉')
  await name.fill('煎豆腐')
  await page.locator('#entry-title').click()
  await expect(first.getByLabel('重量 (g)')).toHaveValue('')
  await expect(first.locator('.estimate')).toHaveCount(0)
  await expect(page.getByText('保存这一餐')).toHaveCount(0)
  await expect(page.getByText('名称已修改')).toBeVisible()
  expect(sent).toHaveLength(1)
  await shot(page,'correction')
  await click(page,'重新估算')
  await expect(page.getByText(/已按新菜名重新估算/)).toBeVisible()
  expect(sent).toHaveLength(2)
  expect(sent[1].image===sent[0].image).toBe(true)
  expect(sent[1].corrections).toEqual([{name:'煎豆腐',reestimate:true},{name:'米饭',reestimate:false}])
  expect(sent[1]).toMatchObject({model:'glm-5.4',paid:true})
  await expect(first.locator('.estimate b')).toHaveText(['10 g','3 g','9 g','133 kcal'])
  await expect(page.getByText(/2 次请求 · 估算 ¥0.0880/)).toBeVisible()
  await expect(first.getByLabel('重量 (g)')).toHaveValue('100')
  await expect(page.locator('fieldset').last().getByLabel('食物名称')).toHaveValue('米饭')
  await expect(page.getByRole('button',{name:'晚餐',exact:true})).toHaveAttribute('aria-pressed','true')
  await shot(page,'corrected')
  await click(page,'保存这一餐')
  await expect(page.getByText('晚餐已保存')).toBeVisible()
  await page.reload()
  await expect(page.locator('.meal-record')).toHaveCount(1)
  await expect(page.locator('.food-label')).toHaveText(['煎豆腐 100 克','米饭 100 克'])
  await expect(page.locator('.macro.protein b')).toHaveText('12.6')
  await expect(page.locator('.metrics b')).toHaveText(['28.9','12.6','9.3'])
  await expect(page.locator('.intake')).toHaveText('249.7')
  const keys=await page.evaluate(async () => {
    const db=await new Promise<IDBDatabase>(resolve=>{
      const request=indexedDB.open('meal-diary')
      request.onsuccess=()=>resolve(request.result)
    })
    const req=db.transaction('meals').objectStore('meals').getAll()
    return new Promise<string[]>(resolve=>{req.onsuccess=()=>{db.close(); resolve(Object.keys(req.result[0]))}})
  })
  expect(keys).not.toContain('upload')
  expect(keys).not.toContain('hint')
  expect(keys).toContain('thumbnail')
})

test('免费纠错保留手填重量、手动食品和删除操作，拒绝改回旧名，允许重试',async ({page})=>{
  await status(page,true)
  const sent:Record<string,unknown>[]=[]
  await page.route('**/api/vision/recognize',route=>{
    sent.push(route.request().postDataJSON())
    return route.fulfill({json:{content:sent.length<3 ? wrongMeal : correctedMeal}})
  })
  await select(page)
  await click(page,'开始识别')
  await click(page,'删除食物 2')
  await click(page,'再加一种食物')
  const manual=page.locator('fieldset').last().getByRole('textbox')
  for (const [i,v] of ['牛奶','100','3','5','3'].entries()) await manual.nth(i).fill(v)
  const first=page.locator('fieldset').first()
  await first.getByLabel('重量 (g)').fill('120')
  await first.getByLabel('食物名称').fill('煎豆腐')
  await expect(first.getByLabel('重量 (g)')).toHaveValue('120')
  await click(page,'重新估算')
  await expect(page.getByRole('alert')).toContainText('不一致')
  await expect(first.getByLabel('食物名称')).toHaveValue('煎豆腐')
  await expect(page.getByText('保存这一餐')).toHaveCount(0)
  expect(sent).toHaveLength(2)
  expect(sent[1].corrections).toEqual([{name:'煎豆腐',reestimate:true,grams:120}])
  await click(page,'重新估算')
  await expect(first.locator('.estimate b')).toHaveText(['12 g','3.6 g','10.8 g','159.6 kcal'])
  await expect(manual.nth(0)).toHaveValue('牛奶')
  await expect(manual.nth(2)).toHaveValue('3')
  await click(page,'保存这一餐')
  await expect(page.locator('.macro.protein b')).toHaveText('15')
  await expect(page.locator('.food-label')).toHaveText(['煎豆腐 120 克','牛奶 100 克'])
})

test('停止估算后仍能撤销改名或手动填营养，不会填回旧食物的值',async ({page})=>{
  await status(page,true)
  let calls=0
  let release!:()=>void
  const wait=new Promise<void>(resolve=>{release=resolve})
  await page.route('**/api/vision/recognize',async route=>{
    calls++
    if (calls>1) await wait
    return route.fulfill({json:{content:calls===1 ? wrongMeal : correctedMeal}}).catch(()=>{})
  })
  await select(page)
  await click(page,'开始识别')
  const first=page.locator('fieldset').first()
  const name=first.getByLabel('食物名称')
  await name.fill('煎豆腐')
  await click(page,'重新估算')
  await expect.poll(()=>calls).toBe(2)
  await click(page,'停止估算')
  release()
  await expect(page.getByRole('alert')).toContainText('已停止')
  await click(page,'撤销改名')
  await expect(name).toHaveValue('炖鸡肉')
  await expect(first.getByLabel('重量 (g)')).toHaveValue('150')
  await name.fill('煎豆腐')
  await click(page,'手动填营养')
  await expect(name).toHaveValue('煎豆腐')
  await expect(first.getByLabel('蛋白质 (g)')).toHaveValue('')
  await click(page,'保存这一餐')
  await expect(page.getByRole('alert')).toContainText('克数')
  expect(calls).toBe(2)
})

test('无需密钥的模拟纠错全程不提交照片或保存记录',async ({page})=>{
  await status(page,false)
  await click(page,'新增加餐')
  await click(page,'拍照识别')
  await click(page,'用示例体验')
  const first=page.locator('fieldset').first()
  await first.getByLabel('食物名称').fill('煎豆腐')
  await click(page,'模拟重新估算')
  await expect(first.getByLabel('重量 (g)')).toHaveValue('100')
  await expect(page.getByText(/模拟结果已更新/)).toBeVisible()
  await click(page,'结束体验')
  await click(page,'返回')
  await expect(page.getByText('暂无饮食记录')).toBeVisible()
})

test('手动录入按食物名称估计含量，支持留空估重、指定克数、停止与保存',async ({page})=>{
  const sent:Record<string,unknown>[]=[]
  await page.route('**/api/vision/estimate',route=>{
    const body = route.request().postDataJSON()
    sent.push(body)
    if (body.name === '半截玉米') {
      return route.fulfill({json:{content:JSON.stringify({foods:[
        {name:'半截玉米',grams:100,protein:4,carbs:22.8,fat:1.2,kcal:118,confidence:'中'},
      ],note:'按半截甜玉米估算'})}})
    }
    return route.fulfill({json:{content:JSON.stringify({foods:[
      {name:'牛肉干',grams:50,protein:22.5,carbs:7.5,fat:2,kcal:138,confidence:'中'},
    ],note:'未指明份量，按 50 克估算'})}})
  })
  await click(page,'新增加餐')
  const first = page.locator('fieldset').first()
  await first.getByRole('button',{name:'估计含量',exact:true}).click()
  await expect(page.getByRole('alert')).toContainText('请先填写食物名称')
  expect(sent).toHaveLength(0)

  await first.getByLabel('食物名称').fill('半截玉米')
  await first.getByRole('button',{name:'估计含量',exact:true}).click()
  await expect(first.getByLabel('重量 (g)')).toHaveValue('100')
  await expect(first.getByLabel('蛋白质 (g)')).toHaveValue('4')
  await expect(first.getByLabel('碳水 (g)')).toHaveValue('22.8')
  await expect(first.getByLabel('脂肪 (g)')).toHaveValue('1.2')
  await expect(first.locator('.estimate-note')).toContainText('AI 估算，仅供参考')
  expect(sent).toEqual([{name:'半截玉米'}])
  await shot(page,'text-estimate')

  await first.getByLabel('重量 (g)').fill('150')
  await expect(first.getByLabel('蛋白质 (g)')).toHaveValue('6')

  await click(page,'再加一种食物')
  const second = page.locator('fieldset').nth(1)
  await second.getByLabel('食物名称').fill('牛肉干')
  await second.getByLabel('重量 (g)').fill('50')
  await second.getByRole('button',{name:'估计含量',exact:true}).click()
  await expect(second.getByLabel('蛋白质 (g)')).toHaveValue('22.5')
  expect(sent[1]).toEqual({name:'牛肉干',grams:50})

  await click(page,'保存这一餐')
  await expect(page.getByText('加餐已保存')).toBeVisible()
  await page.reload()
  await expect(page.locator('.macro.protein b')).toHaveText('28.5')
  await expect(page.getByRole('article',{name:'加餐'}).locator('.food-label')).toHaveText(['半截玉米 150 克','牛肉干 50 克'])
})

test('估计含量支持中途停止并保留已填输入',async ({page})=>{
  let calls=0
  let release!:()=>void
  const wait=new Promise<void>(resolve=>{release=resolve})
  await page.route('**/api/vision/estimate',async route=>{
    calls++
    await wait
    return route.fulfill({json:{content:response}}).catch(()=>{})
  })
  await click(page,'新增加餐')
  const first=page.locator('fieldset').first()
  await first.getByLabel('食物名称').fill('半截玉米')
  await first.getByRole('button',{name:'估计含量',exact:true}).click()
  await expect.poll(()=>calls).toBe(1)
  await first.getByRole('button',{name:'停止',exact:true}).click()
  release()
  await expect(page.getByRole('alert')).toContainText('已停止估算')
  await expect(first.getByLabel('食物名称')).toHaveValue('半截玉米')
  await expect(first.getByRole('button',{name:'估计含量',exact:true})).toBeEnabled()
})
