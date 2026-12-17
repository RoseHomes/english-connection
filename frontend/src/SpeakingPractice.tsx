import { useEffect, useRef, useState } from 'react'
import { Mic, Square } from 'lucide-react'
import type { Media } from './api'
import { AudioState, pauseAudio } from './AudioPlayer'

type Phase = 'idle' | 'request' | 'recording' | 'saving'
type Clip = { url: string; seconds: number }

export function Recorder() {
  const recording = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const urlRef = useRef('')
  const generation = useRef(0)
  const startedAt = useRef(0)
  const stoppedAt = useRef(0)
  const [phase, setPhase] = useState<Phase>('idle')
  const [clip, setClip] = useState<Clip>()
  const [error, setError] = useState('')
  const supported = typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
  useEffect(() => () => {
    generation.current++
    streamRef.current?.getTracks().forEach(track => track.stop())
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
  }, [])

  function stop() {
    stoppedAt.current = performance.now()
    setPhase('saving')
    recording.current?.stop()
  }

  useEffect(() => {
    if (phase !== 'recording') return
    const limit = window.setTimeout(() => {
      if (recording.current?.state === 'recording') stop()
    }, 120000)
    return () => window.clearTimeout(limit)
  }, [phase])

  function clearClip() {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    urlRef.current = ''
    setClip(undefined)
  }

  async function start() {
    const attempt = ++generation.current
    setPhase('request')
    setError('')
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (generation.current !== attempt) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      pauseAudio()
      const recorder = new MediaRecorder(stream)
      const chunks: Blob[] = []
      const release = () => {
        stream?.getTracks().forEach(track => track.stop())
        if (streamRef.current === stream) streamRef.current = null
        if (recording.current === recorder) recording.current = null
      }
      streamRef.current = stream
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      recorder.onstop = () => {
        release()
        if (generation.current !== attempt) return
        if (chunks.length) {
          clearClip()
          const url = URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType }))
          urlRef.current = url
          setClip({ url, seconds: ((stoppedAt.current || performance.now()) - startedAt.current) / 1000 })
        } else setError('ไม่พบเสียงในคลิป โปรดลองอีกครั้ง')
        setPhase('idle')
      }
      recorder.onerror = () => {
        release()
        if (generation.current !== attempt) return
        generation.current++
        setError('บันทึกเสียงไม่สำเร็จ โปรดลองอีกครั้ง')
        setPhase('idle')
      }
      startedAt.current = performance.now()
      stoppedAt.current = 0
      recorder.start(1000)
      recording.current = recorder
      setPhase('recording')
    } catch (failure) {
      stream?.getTracks().forEach(track => track.stop())
      if (generation.current !== attempt) return
      const name = failure instanceof DOMException ? failure.name : ''
      setError(name === 'NotAllowedError' ? 'อนุญาตให้เว็บไซต์ใช้ไมโครโฟนในการตั้งค่าเบราว์เซอร์แล้วลองใหม่'
        : name === 'NotFoundError' ? 'ไม่พบไมโครโฟน กรุณาเชื่อมต่ออุปกรณ์แล้วลองใหม่'
          : 'เปิดไมโครโฟนไม่ได้ ตรวจสอบอุปกรณ์แล้วลองอีกครั้ง')
      setPhase('idle')
    }
  }

  return <section className="recorder">
    <h3>บันทึกเสียงของคุณ</h3>
    <p className="muted">คลิปจะอยู่ในหน้านี้ชั่วคราว จำกัดคลิปละ 2 นาที</p>
    {supported ? <div className="inline-actions">
      {phase === 'recording' ? <button className="primary" onClick={stop}><Square size={16} />หยุดบันทึก</button>
        : <button className="primary" disabled={phase !== 'idle'} onClick={start}><Mic size={17} />{phase === 'request' ? 'กำลังขอสิทธิ์…' : phase === 'saving' ? 'กำลังเตรียมเสียง…' : 'เริ่มบันทึก'}</button>}
      {phase === 'recording' && <span className="media-state" role="status">กำลังบันทึกเสียง</span>}
    </div> : <p role="status">{window.isSecureContext
      ? 'เบราว์เซอร์นี้ไม่รองรับการอัดเสียง ลองอ่านออกเสียงด้วยตนเอง'
      : 'เปิดหน้านี้ผ่าน HTTPS หรือ localhost เพื่อใช้ไมโครโฟน'}</p>}
    {clip && phase === 'idle' && <>
      <AudioState url={clip.url} label="ฟังเสียงที่บันทึก" />
      <div className="inline-actions playback"><span>เวลาที่บันทึกประมาณ {clip.seconds.toFixed(1)} วินาที</span>
        <button className="ghost" onClick={clearClip}>ลบคลิป</button></div>
      <p className="muted">ฟังซ้ำแล้วสังเกตเสียงท้ายคำ การลงน้ำหนัก และจุดที่หยุดหายใจ</p>
    </>}
    {error && <p role="alert" className="error-text">{error}</p>}
  </section>
}

export function SpeakingPractice({ text, media, hint, rehearsal = false }: {
  text?: string; media?: Media; hint?: string; rehearsal?: boolean;
}) {
  const [duration, setDuration] = useState<number>()
  return <div className="speaking-practice">
    {text && <details open={!rehearsal}><summary>{rehearsal ? 'ดูประโยคตัวอย่าง' : 'ข้อความสำหรับฝึก'}</summary>
      <p className="english" lang="en">{text}</p>
      {hint && <p>{hint}</p>}
    </details>}
    {media && <AudioState state={media.media_state} url={media.audio_url} onDuration={setDuration} />}
    {media?.audio_url && <p className="muted">ฟังต้นแบบ พูดตามจังหวะ แล้วบันทึกอีกครั้งเพื่อฟังเทียบ
      {duration !== undefined && ' · ต้นแบบ ' + duration.toFixed(1) + ' วินาทีที่ 1×'}</p>}
    <Recorder />
  </div>
}
