/** Smooth scrolling unless the user asked the system for less motion. */
export function scrollBehavior(): ScrollBehavior {
  const reduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)')?.matches === true
  return reduced ? 'auto' : 'smooth'
}

export function scrollToTop() {
  window.scrollTo({ top: 0, behavior: scrollBehavior() })
}

/** Brings the start of an element to the top of the viewport. */
export function scrollToStart(el: Element | null) {
  el?.scrollIntoView?.({ block: 'start', behavior: scrollBehavior() })
}
