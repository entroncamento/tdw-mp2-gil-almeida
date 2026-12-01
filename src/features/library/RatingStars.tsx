import { useState } from 'react';

// Keep the API's integer 1–10 scale; each half-star is one point.
export function RatingStars({ score, disabled, onRate }: { score: number | null | undefined; disabled: boolean; onRate: (score: number) => void }) {
  const [preview,setPreview] = useState<number | null>(null);
  const visible = disabled ? score ?? 0 : preview ?? score ?? 0;
  return <div className="star-rating" role="group" aria-label="Rate this album from half a star to five stars" onPointerLeave={() => setPreview(null)}>
    {Array.from({ length: 5 }, (_, i) => <div className="star-pair" key={i}>
      {[0,1].map(half => {
        const value=i*2+half+1;
        return <button key={value} type="button" className={`star-half ${half===0?'star-left':'star-right'}${visible>=value?' star-filled':''}`} aria-label={`Rate ${value/2} ${value===2?'star':'stars'} out of 5`} aria-pressed={score===value} disabled={disabled} onPointerEnter={() => setPreview(value)} onFocus={() => setPreview(value)} onBlur={() => setPreview(null)} onClick={() => {setPreview(null);onRate(value);}}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6 14.8 8.7 21.5 9.5 16.6 14.1 17.9 20.8 12 17.5 6.1 20.8 7.4 14.1 2.5 9.5 9.2 8.7Z"/></svg>
        </button>;
      })}
    </div>)}
  </div>;
}
