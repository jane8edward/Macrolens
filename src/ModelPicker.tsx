import { useState } from 'react'
import { defaultFreeModel, flagship, freeModel, supportedModel, vision, type Model } from './visionConfig'

const preference = 'meal-vision-model'
export function useModel() {
  const [model, setModel] = useState<Model>(() => {
    const value = localStorage.getItem(preference)
    return supportedModel(value) ? value : vision.model
  })
  function select(value:Model) {
    localStorage.setItem(preference, value)
    setModel(value)
  }
  return {model,select}
}

export function ModelPicker({model,select}:ReturnType<typeof useModel>) {
  const free = defaultFreeModel()
  return <div className="model-choice" role="group" aria-label="智谱视觉模型">
    <button type="button" aria-pressed={model === flagship} onClick={() => select(flagship)}>
      GLM-5.4
    </button>
    <button type="button" aria-pressed={model !== flagship} onClick={() => select(free)}>
      {free === freeModel ? '4.6V-Flash' : '4V-Flash'} <span>免费</span>
    </button>
  </div>
}
