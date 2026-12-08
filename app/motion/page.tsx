'use client'
// Motion Studio — pick a template, edit its content, watch it live. Each template keeps its own projects.
import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { KineticStudio } from '@/components/motion/KineticStudio'
import { PriceStudio } from '@/components/motion/PriceStudio'

const TEMPLATES = [
  { id: 'kinetic', name: 'Kinetic Short', hint: '60 s vertical, 16 scenes of kinetic type' },
  { id: 'price', name: 'Price every year', hint: 'rolling counter + chart, any yearly data' },
] as const

export default function MotionStudioPage() {
  return <Suspense fallback={<div style={{ minHeight:'100vh', background:'#0a0a0f' }} />}><MotionStudio /></Suspense>
}

function MotionStudio() {
  const router = useRouter()
  const params = useSearchParams()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const t = params.get('t') === 'price' ? 'price' : 'kinetic'
  if (!mounted) return <div style={{ minHeight:'100vh', background:'#0a0a0f' }} />

  const tabs = (
    <div style={{ display:'flex', gap:4, padding:'0.5rem 1.25rem 0', borderBottom:'1px solid #2a2a3a', background:'#0a0a0f' }}>
      {TEMPLATES.map(x => (
        <button key={x.id} onClick={() => router.push(x.id === 'kinetic' ? '/motion' : '/motion?t=price')} title={x.hint}
          style={{ padding:'0.5rem 0.9rem', border:'none', borderBottom:'2px solid '+(t === x.id ? '#2FB8AC' : 'transparent'), background:'none', color: t === x.id ? '#f0f0ff' : '#8888aa', cursor:'pointer', fontFamily:'inherit', fontSize:'0.8rem', fontWeight:600 }}>
          {x.name}
        </button>
      ))}
    </div>
  )
  return t === 'price' ? <PriceStudio key="price" tabs={tabs} /> : <KineticStudio key="kinetic" tabs={tabs} />
}
