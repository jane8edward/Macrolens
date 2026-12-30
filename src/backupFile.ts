import { Capacitor, registerPlugin } from '@capacitor/core'

const backupFile = registerPlugin<{
  save(data:{filename:string; text:string}):Promise<{saved:boolean}>
}>('BackupFile')

export async function saveBackup(filename:string, text:string) {
  if (Capacitor.isNativePlatform()) {
    const {saved} = await backupFile.save({filename,text})
    return saved ? '备份已保存到所选位置。' : '已取消导出。'
  }
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([text], {type:'application/json'}))
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(()=>URL.revokeObjectURL(url),60000)
  return '已生成备份，请在浏览器下载列表中确认文件已保存。'
}
