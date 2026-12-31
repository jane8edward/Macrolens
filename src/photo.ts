import { Camera, CameraErrorCode, MediaTypeSelection } from '@capacitor/camera'

export type Photo = {upload:string; thumbnail:string; source?:Blob}

export async function fromPhone(camera:boolean) {
  try {
    const options = {quality:92, saveToGallery:false}
    const result = camera
      ? await Camera.takePhoto(options)
      : (await Camera.chooseFromGallery({...options, mediaType:MediaTypeSelection.Photo, allowMultipleSelection:false})).results[0]
    if (!result) return
    if (!result.webPath) throw Error()
    const response = await fetch(result.webPath)
    if (!response.ok) throw Error()
    return await response.blob()
  } catch (e) {
    const code = (e as {code?:string})?.code
    if (code === CameraErrorCode.TakePhotoCancelled || code === CameraErrorCode.ChooseMediaCancelled) return
    throw Error('无法获取照片，请检查相机或相册权限。')
  }
}

export async function preparePhoto(file:Blob):Promise<Photo> {
  if (!file.size || file.size > 32 * 1024 * 1024 || file.type === 'image/svg+xml') {
    throw Error('请选用 32 MB 以内的普通照片。')
  }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const longest = Math.max(img.naturalWidth, img.naturalHeight)
    if (!longest) throw Error()
    function jpeg(limit:number) {
      const scale = Math.min(limit / longest, 1)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img,0,0,canvas.width,canvas.height)
      const result = canvas.toDataURL('image/jpeg', limit === 512 ? 0.78 : 0.86)
      if (!result.startsWith('data:image/jpeg;')) throw Error()
      return result
    }
    return {upload:jpeg(1024), thumbnail:jpeg(512), source:file}
  } catch {
    throw Error('无法读取这张图片，请换一张 JPG、PNG 或 WebP 照片。')
  } finally {
    URL.revokeObjectURL(url)
  }
}
