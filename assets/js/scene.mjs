// seconds a scene takes to catch up with the scroll position.
const SCROLL_SMOOTHING = 0.6;

export class Scene {
  constructor(heightRatio) {
    const scrollSection = document.querySelector('div#scroll-section');
    const scene = document.querySelector(`section#${this.getName()}`);
    scene.style.height = `${Math.round(heightRatio * 100)}vh`;
    this.heightRatio = heightRatio;
    // how much of the timeline the scroll covers. see endAt().
    this.travel = 1;
  }

  // ends the scene when the timeline reaches `time`, without changing the
  // scroll speed: the section gets shorter by the part that is cut off.
  endAt(time, tl, originalDuration = tl.duration()) {
    const section = document.querySelector(`section#${this.getName()}`);
    this.travel = Math.min(1, time / tl.duration());
    const scrolled = Math.min(1, time / originalDuration);
    section.style.height = `${Math.round(100 + (this.heightRatio * 100 - 100) * scrolled)}vh`;
  }

  getName() {
    return this.constructor.name;
  }

  init() {
    let tl = gsap.timeline({
      paused: true,
      defaults: { ease: "none" }
    });
    tl.progress(0);

    const scene = document.querySelector(`section#${this.getName()}`);
    const pinWrap = scene.querySelector(".pin-bg");
    // measure with the pinned box (100vh), not window.innerHeight: on mobile the
    // latter changes as the address bar slides and would shift the pin range.
    const pinDistance = () => Math.max(scene.offsetHeight - pinWrap.offsetHeight + 1, 1);

    const me = this;
    ScrollTrigger.create({
      trigger: scene,
      start: 'top top',
      end: () => `+=${pinDistance()}`,
      invalidateOnRefresh: true,
      anticipatePin: 1,
      pin: pinWrap,
      pinSpacing: false,
      // ease toward the scroll position instead of jumping with every wheel step.
      // `scrub` cannot do it here: it only smooths an animation bound to the trigger.
      onUpdate(self) {
        gsap.to(tl, {
          progress: (1 - self.progress) * me.travel,
          duration: SCROLL_SMOOTHING,
          ease: "power3.out",
          overwrite: true,
        });
      }
    });

    return this._onAnimate(tl);
  }

  _onAnimate(tl) {}
}
