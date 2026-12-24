import { useCallback, useEffect, useRef, useState } from 'react'
import { toIsbn13 } from '../../shared/isbn.ts'
import { Button } from '../bits.tsx'

interface Detector {
  detect(source: ImageBitmapSource): Promise<{ rawValue: string }[]>
}
const FORMATS = ['ean_13', 'upc_a', 'upc_e'] as const

let detector: Promise<Detector> | null = null

/** Uses the phone's own barcode reader when it has one, and brings its own (for iPhones and most computers) when not. */
function getDetector(): Promise<Detector> {
  detector ??= (async () => {
    const native = (globalThis as { BarcodeDetector?: { new (o: object): Detector; getSupportedFormats(): Promise<string[]> } }).BarcodeDetector
    if (native && (await native.getSupportedFormats().catch(() => [] as string[])).includes('ean_13')) return new native({ formats: ['ean_13'] })
    const [{ BarcodeDetector, prepareZXingModule }, wasm] = await Promise.all([
      import('barcode-detector/ponyfill'),
      import('zxing-wasm/reader/zxing_reader.wasm?url'),
    ])
    // Served from our own site, so scanning works without calling anyone else.
    prepareZXingModule({ overrides: { locateFile: () => wasm.default } })
    return new BarcodeDetector({ formats: [...FORMATS] })
  })()
  detector.catch(() => {
    detector = null
  })
  return detector
}

let audio: AudioContext | null = null
/** A soft wooden tap. */
export function tap(good = true) {
  navigator.vibrate?.(good ? 35 : [20, 60, 20])
  try {
    audio ??= new AudioContext()
    const [osc, gain] = [audio.createOscillator(), audio.createGain()]
    const t = audio.currentTime
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(good ? 660 : 300, t)
    osc.frequency.exponentialRampToValueAtTime(good ? 880 : 220, t + 0.09)
    gain.gain.setValueAtTime(0.12, t)
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18)
    osc.connect(gain).connect(audio.destination)
    osc.start(t)
    osc.stop(t + 0.2)
  } catch {
    // Silence is fine too.
  }
}

const NOT_A_BOOK = "That's a shop barcode. Look for the one starting 978, sometimes inside the front cover."

export function Scanner({ onIsbn }: { onIsbn: (isbn: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [hint, setHint] = useState('Starting the camera…')
  const [failed, setFailed] = useState(false)
  const [torch, setTorch] = useState<{ track: MediaStreamTrack; on: boolean } | null>(null)
  const [flash, setFlash] = useState(0)
  const last = useRef({ code: '', at: 0 })

  const accept = useCallback(
    (codes: string[], always = false): boolean => {
      const isbn = codes.map(toIsbn13).find(Boolean)
      if (!isbn) {
        if (codes.length) setHint(NOT_A_BOOK)
        return false
      }
      const now = Date.now()
      // The same book sits in front of the camera for many frames. Count it once.
      const repeat = last.current.code === isbn && now - last.current.at < 4000
      last.current = { code: isbn, at: now }
      if (repeat && !always) return true
      tap()
      setFlash((n) => n + 1)
      setHint('Got it. Next book when you’re ready.')
      onIsbn(isbn)
      return true
    },
    [onIsbn],
  )

  useEffect(() => {
    let stream: MediaStream | null = null
    let stopped = false
    let timer = 0
    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setFailed(true)
        setHint('The live camera needs a secure (https) address. A photo of the barcode works too.')
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        })
      } catch (e) {
        setFailed(true)
        setHint(
          (e as Error).name === 'NotAllowedError'
            ? 'The camera is blocked for this site. Allow it in your browser’s site settings, or take a photo instead.'
            : 'No camera found here. A photo of the barcode works too.',
        )
        return
      }
      const el = video.current
      if (stopped || !el) return stream.getTracks().forEach((t) => t.stop())
      el.srcObject = stream
      await el.play().catch(() => {})
      const [track] = stream.getVideoTracks()
      const can = (track.getCapabilities?.() ?? {}) as { torch?: boolean; focusMode?: string[] }
      if (can.torch) setTorch({ track, on: false })
      if (can.focusMode?.includes('continuous')) void track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {})
      let reader: Detector
      try {
        reader = await getDetector()
      } catch {
        setFailed(true)
        setHint('The barcode reader didn’t load. Check your connection and open this again.')
        return
      }
      setHint('Hold the barcode on the back of the book inside the frame.')
      const look = async () => {
        if (stopped) return
        if (el.readyState >= 2 && document.visibilityState === 'visible') {
          const found = await reader.detect(el).catch(() => [])
          if (!stopped && found.length) accept(found.map((f) => f.rawValue))
        }
        timer = window.setTimeout(look, 160)
      }
      void look()
    })()
    return () => {
      stopped = true
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [accept])

  const fromPhoto = async (file: File | undefined) => {
    if (!file) return
    setHint('Reading the photo…')
    try {
      const found = await (await getDetector()).detect(await createImageBitmap(file))
      if (!found.length) setHint('Couldn’t find a barcode in that photo. Try closer, flat and in good light.')
      else accept(found.map((f) => f.rawValue), true)
    } catch {
      setHint('That photo couldn’t be read. Try another one.')
    }
  }

  return (
    <div className="scanner">
      {!failed && (
        <div className="viewfinder">
          <video ref={video} playsInline muted />
          <div className="frame" key={flash} data-flash={flash > 0} />
          {torch && (
            <button
              type="button" className="torch" aria-pressed={torch.on}
              onClick={() => {
                void torch.track.applyConstraints({ advanced: [{ torch: !torch.on } as MediaTrackConstraintSet] })
                setTorch({ ...torch, on: !torch.on })
              }}
            >
              Light
            </button>
          )}
        </div>
      )}
      <p className="hint" role="status">{hint}</p>
      <label className="btn btn-quiet photo">
        Use a photo instead
        <input
          type="file" accept="image/*" capture="environment" className="sr"
          onChange={(e) => {
            void fromPhoto(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </label>
    </div>
  )
}

/** Keeps the big reader file out of the way until someone wants to scan. */
export const TypeIsbn = ({ onIsbn }: { onIsbn: (isbn: string) => void }) => {
  const [text, setText] = useState('')
  const isbn = toIsbn13(text)
  return (
    <form
      className="type-isbn"
      onSubmit={(e) => {
        e.preventDefault()
        if (!isbn) return
        onIsbn(isbn)
        setText('')
      }}
    >
      <label className="field">
        <span>Or type the number under the barcode</span>
        <input inputMode="numeric" value={text} onChange={(e) => setText(e.target.value)} placeholder="978…" />
      </label>
      <Button type="submit" disabled={!isbn}>Add</Button>
    </form>
  )
}
