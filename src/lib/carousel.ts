// Initialises image carousels within `root`. Safe to call repeatedly; each
// gallery is only wired once. Single-image galleries are ignored.
export function initCarousels(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('.pv-gallery').forEach((gal) => {
    if (gal.dataset.init) return;
    const count = Number(gal.dataset.count || '1');
    if (count <= 1) return;
    gal.dataset.init = '1';

    const track = gal.querySelector<HTMLElement>('.pv-track');
    const prev = gal.querySelector<HTMLElement>('.pv-gal-prev');
    const next = gal.querySelector<HTMLElement>('.pv-gal-next');
    const dots = Array.from(gal.querySelectorAll<HTMLElement>('.pv-dot'));
    if (!track) return;
    let i = 0;

    const update = () => {
      track.style.transform = `translateX(-${i * 100}%)`;
      if (prev) prev.hidden = i === 0;
      if (next) next.hidden = i === count - 1;
      dots.forEach((d, k) => d.classList.toggle('active', k === i));
    };

    prev?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (i > 0) { i--; update(); }
    });
    next?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (i < count - 1) { i++; update(); }
    });

    // Basic swipe on touch devices.
    let x0: number | null = null;
    gal.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    gal.addEventListener('touchend', (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0;
      if (dx < -40 && i < count - 1) { i++; update(); }
      else if (dx > 40 && i > 0) { i--; update(); }
      x0 = null;
    });

    update();
  });
}
