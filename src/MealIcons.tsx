import type { MealType } from './nutrition'

const shapes = {
  早餐: <>
    <path d="M7 3.5h11a4.5 4.5 0 0 1 3 7.85V23a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V11.7A4.5 4.5 0 0 1 7 3.5Z"/>
    <path d="M18 3.5h3a4.5 4.5 0 0 1 3 7.85V23a2 2 0 0 1-2 2h-4"/>
    <path d="M10 15h.3m4.7 2h.3m-5.1 3h.3m5.7-8.5h.3"/>
  </>,
  午餐: <>
    <path d="M3 11.2h22v1.3c0 4.6-2.4 8.2-6.4 10.1L18 25h-8l-.6-2.4C5.4 20.7 3 17.1 3 12.5Z"/>
    <path d="M5 11.2a5.4 5.4 0 0 1 4.2-5.1 5.6 5.6 0 0 1 9.6 0 5.4 5.4 0 0 1 4.2 5.1M7.5 15a7 7 0 0 0 2.5 3.8"/>
  </>,
  晚餐: <>
    <path d="M18.5 18.5c-1.7 1.7-3.7.6-6.5 1.2a8.4 8.4 0 1 1 7.7-7.7c-.6 2.8.5 4.8-1.2 6.5Z"/>
    <path d="M16.1 19.4l2.7 2.8a2.6 2.6 0 1 0 5 .7 2.6 2.6 0 1 0-1.6-4.1l-2.8-2.7M8 11h.2m4-3h.2m-1.5 6.3h.2"/>
  </>,
  加餐: <>
    <path d="M14 7C9 4.7 4.7 7.1 3.8 12.4c-.8 4.9 3.6 13.2 7.4 12.5a10 10 0 0 1 5.6 0c3.8.7 8.2-7.6 7.4-12.5C23.3 7.1 19 4.7 14 7Z"/>
    <path d="M14 7c0-2-1-3.7-2.4-4.6M20.1 14.9a8.8 8.8 0 0 1-2.2 4.6"/>
  </>,
}

export function MealIcon({type}:{type:MealType}) {
  return <svg aria-hidden="true" viewBox="0 0 28 28" width="28" height="28" fill="none"
    stroke="currentColor" strokeWidth="2.05" strokeLinecap="round" strokeLinejoin="round">
    {shapes[type]}
  </svg>
}

export function EmptyDiary() {
  return <section className="empty-diary">
    <svg aria-hidden="true" width="114" height="94" viewBox="0 0 114 94" fill="none">
      <circle cx="57" cy="47" r="39" fill="#f2f2f2"/>
      <circle cx="57" cy="47" r="30" fill="white" stroke="#d4d4d4" strokeWidth="2"/>
      <circle cx="57" cy="47" r="22" stroke="#e8e8e8" strokeWidth="2"/>
      <g stroke="#a3a3a3" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 24v13a5 5 0 0 0 10 0V24m-5 0v13m0 5v28M104 70V24c-5 3.5-7 12-7 23h7"/>
      </g>
      <path d="M48 56c-9-17 12-18 20-21 1 18-5 26-17 23Z" fill="#b9dd72"/>
      <path d="m45 62 15-17" stroke="#698c3d" strokeWidth="2.5" strokeLinecap="round"/>
    </svg>
    <h2>暂无饮食记录</h2>
    <p>点击下方「记饮食」，记录第一餐</p>
  </section>
}
