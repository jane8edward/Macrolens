import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Pencil, Trash2 } from 'lucide-react'
import { db, LibraryError, type LibraryItem } from './db'
import { blank, draftFromFood, fmt, unitName } from './nutrition'
import { NutritionEditor } from './NutritionEditor'
import { useBackHandler } from './backNav'

export function LibraryEditorDialog({listing,close,done}:{listing:{item?:LibraryItem};close:()=>void;done:()=>void}) {
  return <NutritionEditor initial={listing.item ? draftFromFood(listing.item.food) : blank()}
    adding={!listing.item} library={listing} close={close} apply={done}/>
}

function DeleteFood({item,close}:{item:LibraryItem;close:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  useEffect(()=>{
    const dialog=ref.current!
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  useBackHandler(true,()=>{if(!busy)close()})
  async function remove() {
    if(busy)return
    setBusy(true)
    try {await db.deleteFood(item);close()}
    catch(e) {setError(e instanceof LibraryError ? e.message : '删除失败，请稍后重试。');setBusy(false)}
  }
  return <dialog className="meal-sheet" ref={ref} aria-label="删除库中食物" onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <div>
      <h2 className="break-all">从自定义食物中删除「{item.food.name}」？</h2>
      <p className="sheet-hint">已有记录和本餐草稿都会保留。</p>
      {error && <p role="alert">{error}</p>}
      <div className="action-row">
        <button type="button" className="secondary" disabled={busy} onClick={close}>取消</button>
        <button type="button" className="primary" disabled={busy} onClick={remove}>确认删除</button>
      </div>
    </div>
  </dialog>
}

type Props={items:LibraryItem[];edit:(item:LibraryItem)=>void;disabled:boolean}
export function LibraryManager({items,edit,disabled}:Props) {
  const [target,setTarget]=useState<LibraryItem>()
  return <div className="library-manager">
    {!items.length && <p className="sheet-hint">暂无匹配的食物</p>}
    {items.map(item=><div key={item.id} className="library-row">
      <div><b>{item.food.name}</b><small>{fmt(item.food.grams)} {unitName(item.food)} · {fmt(item.food.kcal)} 千卡</small></div>
      <button type="button" disabled={disabled} aria-label={'编辑'+item.food.name} onClick={()=>edit(item)}><Pencil size={17}/></button>
      <button type="button" disabled={disabled} aria-label={'删除'+item.food.name} onClick={()=>setTarget(item)}><Trash2 size={17}/></button>
    </div>)}
    {target && createPortal(<DeleteFood item={target} close={()=>setTarget(undefined)}/>,document.body)}
  </div>
}
