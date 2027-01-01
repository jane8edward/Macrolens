export type Sample={x:number;t:number}

// px/ms over a short trailing window. A pause before release cancels a flick.
export function velocity(samples:Sample[],x:number,t:number) {
  while(samples.length && t-samples[0].t>95) samples.shift()
  const first=samples[0]
  samples.push({x,t})
  return first && t>first.t ? (x-first.x)/(t-first.t) : 0
}

export function dragOffset(dx:number,width:number,canMove:boolean) {
  if(canMove) return Math.max(-width,Math.min(width,dx))
  // Soft stop at today. The farther the drag, the stronger the resistance.
  return Math.sign(dx)*width*0.1*(1-Math.exp(-Math.abs(dx)/(width*0.35)))
}

export function willTurn(dx:number,width:number,speed:number) {
  if(Math.abs(dx)<36 || speed*Math.sign(dx)<-0.45) return false
  return Math.abs(dx)>=width*0.25 || speed*Math.sign(dx)>=0.55
}

export function settleTime(distance:number,width:number,speed:number) {
  return Math.round(Math.max(115,Math.min(280,140+155*distance/width-38*Math.abs(speed))))
}
