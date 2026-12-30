import { clearAtlas } from './services/atlasCache'
import { useEffect, useRef, useState, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import {
  CircleHelp,
  CloudUpload,
  FolderOpen,
  ShieldCheck,
  LockKeyhole,
  ArrowUpRight,
  LoaderCircle,
  BookOpen,
} from 'lucide-react'
import { HeroMap } from './components/HeroMap'
import { Modal, Guide, Privacy } from './components/Modal'
import { MAX_FILE_SIZE_MB } from './config'
import { validate } from './services/timelineParser'
import type { Project } from './types'
import './style.css'
const Editor = lazy(() => import('./components/Editor'))
function App() {
  const [modal, setModal] = useState(''),
    [project, setProject] = useState<Project>(),
    [drag, setDrag] = useState(false),
    [error, setError] = useState(''),
    [phase, setPhase] = useState(''),
    [progress, setProgress] = useState(0)
  const input = useRef<HTMLInputElement>(null),
    job = useRef<Worker | null>(null)
  function cancel() {
    job.current?.terminate()
    job.current = null
    setPhase('')
    setProgress(0)
  }
  useEffect(() => () => job.current?.terminate(), [])
  function open(file?: File) {
    if (!file) return
    cancel()
    setError('')
    try {
      validate(file)
      setPhase('Reading ' + file.name)
      const worker = new Worker(new URL('./workers/jsonParser.worker.ts', import.meta.url), {
        type: 'module',
      })
      job.current = worker
      worker.onmessage = ({ data: d }) => {
        if (d.progress != null) setProgress(d.progress)
        if (d.phase) setPhase(d.phase)
        if (d.error) {
          cancel()
          setError(d.error)
        }
        if (d.data) {
          cancel()
          setProject({ ...d.data, name: file.name, size: file.size })
          window.scrollTo(0, 0)
        }
      }
      worker.onerror = () => {
        cancel()
        setError('Unable to process this file. Try a smaller export or another browser.')
      }
      worker.postMessage(file)
    } catch (e) {
      cancel()
      setError((e as Error).message)
    }
  }
  function clear() {
    clearAtlas()
    setProject(undefined)
    setError('')
    window.scrollTo(0, 0)
  }
  return (
    <div className={project ? 'studio' : 'landing'}>
      {!project && <HeroMap />}
      <header>
        <button className="brand" onClick={clear} aria-label="Travel Wrapped home">
          <img src="/mark.svg" alt="" />
          Travel Wrapped
        </button>
        <nav>
          <button onClick={() => setModal('help')} aria-label="Export guide">
            <BookOpen /> <span>Export guide</span>
          </button>
          <button onClick={() => setModal('privacy')} aria-label="Privacy">
            <ShieldCheck /> <span>Privacy</span>
          </button>
        </nav>
      </header>
      {project ? (
        <Suspense fallback={<LoaderCircle className="spin mx-auto" />}>
          <Editor project={project} clear={clear} />
        </Suspense>
      ) : (
        <main className="hero">
          <h1>
            Your Journey.
            <br />
            <span>Your Story.</span>
          </h1>
          <p className="lead">Turn your Google Maps Timeline into a cinematic travel video.</p>
          <div
            className={'upload ' + (drag ? 'drag' : '')}
            onDragOver={(e) => {
              e.preventDefault()
              setDrag(true)
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDrag(false)
              open(e.dataTransfer.files[0])
            }}
          >
            {phase ? (
              <div className="processing">
                <LoaderCircle className="spin" />
                <strong>{phase}</strong>
                <progress max={1} value={progress} />
                <button onClick={cancel}>Cancel</button>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-4">
                  <div className="cloud">
                    <CloudUpload size={30} />
                  </div>
                  <div>
                    <h2>Drop your Timeline JSON here</h2>
                    <p>JSON files up to {MAX_FILE_SIZE_MB} MB</p>
                  </div>
                </div>
                <div className="actions">
                  <button className="primary" onClick={() => input.current?.click()}>
                    <FolderOpen />
                    Browse files
                  </button>
                </div>
              </>
            )}
            <input
              type="file"
              accept=".json,application/json"
              ref={input}
              hidden
              onChange={(e) => {
                open(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </div>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button className="guide" onClick={() => setModal('help')}>
            <CircleHelp size={17} />
            How to export Timeline JSON <ArrowUpRight size={16} />
          </button>
        </main>
      )}
      {!project && (
        <footer>
          <LockKeyhole size={16} />
          Your file stays on your device
        </footer>
      )}
      {modal && (
        <Modal
          close={() => setModal('')}
          title={modal === 'help' ? 'How to export Timeline JSON' : 'Privacy & map credits'}
        >
          {modal === 'help' ? <Guide /> : <Privacy />}
        </Modal>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
