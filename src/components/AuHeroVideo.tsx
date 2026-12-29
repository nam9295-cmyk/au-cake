import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { hero } from '../content/au-home-v02.json'

const mobileQuery = hero.mobileQuery
const reducedMotionQuery = '(prefers-reduced-motion: reduce)'
type HeroVariant = 'desktop' | 'mobile' | 'still'
type PlaybackState = 'loading' | 'playing' | 'blocked' | 'failed'

function subscribeToPreferences(onChange: () => void) {
  const queries = [window.matchMedia(mobileQuery), window.matchMedia(reducedMotionQuery)]
  queries.forEach(query => query.addEventListener('change', onChange))
  return () => queries.forEach(query => query.removeEventListener('change', onChange))
}

function getVariant(): HeroVariant {
  if (window.matchMedia(reducedMotionQuery).matches) return 'still'
  return window.matchMedia(mobileQuery).matches ? 'mobile' : 'desktop'
}

function getServerVariant(): HeroVariant {
  return 'still'
}

function HeroMedia({ variant, enabled, manuallyPaused, onManualPause, language = 'en' }: {
  variant: HeroVariant
  enabled: boolean
  manuallyPaused: boolean
  onManualPause: (paused: boolean) => void
  language?: 'en' | 'ko'
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const posterRef = useRef<HTMLImageElement>(null)
  const manuallyPausedRef = useRef(manuallyPaused)
  const requestPlaybackRef = useRef<() => void>(() => {})
  const pauseIntentionallyRef = useRef<() => void>(() => {})
  const [playbackState, setPlaybackState] = useState<PlaybackState>('loading')
  const failed = playbackState === 'failed'
  const mediaPath = variant === 'mobile' ? hero.mobile : hero.desktop
  const [posterReady, setPosterReady] = useState(false)
  const showVideo = enabled && posterReady && variant !== 'still' && !failed

  useEffect(() => {
    const poster = posterRef.current
    if (!enabled || variant === 'still' || !poster) return
    let active = true
    let frame = 0
    function afterPoster() {
      if (!active) return
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => setPosterReady(true))
      })
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      void poster.decode().then(afterPoster, afterPoster)
    })
    observer.observe(poster)
    return () => { active = false; observer.disconnect(); cancelAnimationFrame(frame) }
  }, [enabled, variant])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    video.defaultMuted = true
    video.muted = true
    let inView = false
    let disposed = false
    let pending = false
    let attempt = 0
    let retryUsed = false
    let canPlayWhilePending = false
    let policyBlocked = false
    let blockedFailure = false
    let hasPlayed = false
    let intentionalPauseEvents = 0

    const requestPlayback = () => {
      if (disposed || document.hidden || !inView || manuallyPausedRef.current || pending || !video.paused) return false
      video.defaultMuted = true
      video.muted = true
      blockedFailure = false
      const currentAttempt = ++attempt
      pending = true
      void video.play().then(() => {
        if (disposed || currentAttempt !== attempt) return
        pending = false
        canPlayWhilePending = false
      }).catch((error: unknown) => {
        if (disposed || currentAttempt !== attempt) return
        pending = false
        if (error instanceof DOMException && error.name === 'NotAllowedError') {
          policyBlocked = true
          blockedFailure = true
          setPlaybackState('blocked')
          return
        }
        if (video.error || (error instanceof DOMException && error.name === 'NotSupportedError')) {
          setPlaybackState('failed')
          return
        }
        if (canPlayWhilePending && !retryUsed) {
          canPlayWhilePending = false
          if (retryOnce()) return
        }
        if (error instanceof DOMException && error.name === 'AbortError') {
          if (document.hidden || !inView || manuallyPausedRef.current) return
          if (!retryUsed) queueMicrotask(retryOnce)
          else {
            blockedFailure = true
            setPlaybackState('blocked')
          }
          return
        }
        blockedFailure = true
        setPlaybackState('blocked')
      })
      return true
    }
    const retryOnce = () => {
      if (retryUsed) return false
      if (!requestPlayback()) return false
      retryUsed = true
      return true
    }
    const pauseIntentionally = () => {
      attempt += 1
      pending = false
      canPlayWhilePending = false
      if (!video.paused) intentionalPauseEvents += 1
      video.pause()
    }
    requestPlaybackRef.current = () => {
      retryUsed = false
      policyBlocked = false
      canPlayWhilePending = false
      setPlaybackState('loading')
      requestPlayback()
    }
    pauseIntentionallyRef.current = pauseIntentionally

    const syncPlayback = () => {
      if (document.hidden || !inView || manuallyPausedRef.current) {
        setPlaybackState('loading')
        pauseIntentionally()
      } else {
        retryUsed = false
        policyBlocked = false
        requestPlayback()
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      const wasInView = inView
      inView = entry.isIntersecting
      if (!inView || !wasInView) syncPlayback()
    })
    const onCanPlay = () => {
      if (retryUsed || policyBlocked) return
      if (pending) {
        canPlayWhilePending = true
        return
      }
      retryOnce()
    }
    const onPlaying = () => {
      if (document.hidden || !inView || manuallyPausedRef.current) {
        pauseIntentionally()
        return
      }
      hasPlayed = true
      retryUsed = false
      canPlayWhilePending = false
      policyBlocked = false
      blockedFailure = false
      setPlaybackState('playing')
    }
    const onPause = () => {
      if (disposed) return
      const intentional = intentionalPauseEvents > 0
      if (intentional) intentionalPauseEvents -= 1
      if (video.error) {
        setPlaybackState('failed')
        return
      }
      if (blockedFailure) return
      if (intentional) {
        if (video.paused) setPlaybackState('loading')
        return
      }
      if (!video.paused) return
      if (retryUsed && pending) {
        setPlaybackState('loading')
        return
      }
      const interruptedPending = pending
      attempt += 1
      pending = false
      canPlayWhilePending = false
      setPlaybackState('loading')
      if (document.hidden || !inView || manuallyPausedRef.current || retryUsed || (!hasPlayed && !interruptedPending)) return
      queueMicrotask(retryOnce)
    }
    const onError = () => setPlaybackState('failed')
    observer.observe(video)
    document.addEventListener('visibilitychange', syncPlayback)
    video.addEventListener('canplay', onCanPlay)
    video.addEventListener('playing', onPlaying)
    video.addEventListener('pause', onPause)
    video.addEventListener('error', onError)
    syncPlayback()
    return () => {
      disposed = true
      attempt += 1
      observer.disconnect()
      document.removeEventListener('visibilitychange', syncPlayback)
      video.removeEventListener('canplay', onCanPlay)
      video.removeEventListener('playing', onPlaying)
      video.removeEventListener('pause', onPause)
      video.removeEventListener('error', onError)
      requestPlaybackRef.current = () => {}
      pauseIntentionallyRef.current = () => {}
      video.pause()
    }
  }, [showVideo])

  function togglePlayback() {
    const video = videoRef.current
    if (!video) return
    const pause = !video.paused
    manuallyPausedRef.current = pause
    onManualPause(pause)
    if (pause) {
      setPlaybackState('loading')
      pauseIntentionallyRef.current()
    }
    else requestPlaybackRef.current()
  }

  const showControl = manuallyPaused || playbackState === 'playing' || playbackState === 'blocked'
  const playLabel = manuallyPaused || playbackState === 'blocked'

  return (
    <div className="rd-hero-photo-wrap" data-playback={playbackState}>
      <picture className="rd-hero-poster">
        <source media={mobileQuery} srcSet={`${hero.mobile}.webp`} width={834} height={1112} />
        <img
          ref={posterRef}
          className="rd-hero-photo"
          src={`${hero.desktop}.webp`}
          width={1600}
          height={900}
          alt="Chocolate cake with a cut slice"
          fetchPriority="high"
        />
      </picture>
      {showVideo && (
        <>
          <video
            ref={videoRef}
            className="rd-hero-photo"
            src={`${mediaPath}.mp4`}
            poster={`${mediaPath}.webp`}
            muted
            loop
            playsInline
            preload="metadata"
            aria-hidden="true"
            tabIndex={-1}
          />
          {showControl && (
            <button
              type="button"
              className="rd-hero-video-toggle"
              aria-label={language === 'ko'
                ? (playLabel ? '히어로 영상 재생' : '히어로 영상 일시정지')
                : (playLabel ? 'Play hero video' : 'Pause hero video')}
              onClick={togglePlayback}
            >
              {language === 'ko'
                ? (playLabel ? '영상 재생' : '영상 일시정지')
                : (playLabel ? 'Play video' : 'Pause video')}
            </button>
          )}
        </>
      )}
    </div>
  )
}

export function AuHeroVideo({ enabled = true, language = 'en' }: { enabled?: boolean; language?: 'en' | 'ko' }) {
  const variant = useSyncExternalStore(subscribeToPreferences, getVariant, getServerVariant)
  const [manuallyPaused, setManuallyPaused] = useState(false)
  return <HeroMedia key={variant} variant={variant} enabled={enabled} manuallyPaused={manuallyPaused} onManualPause={setManuallyPaused} language={language} />
}
