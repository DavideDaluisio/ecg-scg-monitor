import { overviewStart, reviewWindowStart } from '../plot/reviewWindow.ts'
import { resumeDisplay } from '../state/review.ts'
import { BUFFER_SECONDS } from '../state/session.ts'
import { useAppStore } from '../state/store.ts'
import { OverviewView } from './OverviewView.tsx'

// The bar under the plots: the overview of the last 30 s (where the plots are in them, and the markers), and a line
// that says whether the plots are live or paused, and then which seconds they show. Moving in time and zooming are
// done on the plots themselves (src/plot/plotGestures.ts); a click on the overview also jumps there.
export function ReviewBar() {
  const state = useAppStore((s) => s.status.state)
  const paused = useAppStore((s) => s.paused)
  const reviewEndS = useAppStore((s) => s.reviewEndS)
  const hasData = useAppStore((s) => s.sessionChannels.length > 0)

  // Nothing to look back at before the first session.
  if (!hasData) return null

  // The strip always spans 30 s: in a shorter session the trace stops before the right end.
  const stripStartS = paused ? overviewStart(reviewEndS, BUFFER_SECONDS) : 0

  return (
    <section className="review-bar" aria-label="Review">
      <OverviewView />
      <div className="timeline-labels">
        {paused ? (
          <>
            <span>{stripStartS.toFixed(1)} s</span>
            <span>{(stripStartS + BUFFER_SECONDS).toFixed(1)} s</span>
          </>
        ) : (
          <>
            <span>−{BUFFER_SECONDS} s</span>
            <span>now</span>
          </>
        )}
      </div>
      <ReviewStatusLine running={state === 'running'} />
    </section>
  )
}

// Live or paused, and which seconds the plots show: a paused plot must never be mistaken for the live signal.
function ReviewStatusLine({ running }: { running: boolean }) {
  const paused = useAppStore((s) => s.paused)
  const windowSeconds = useAppStore((s) => s.windowSeconds)
  const reviewEndS = useAppStore((s) => s.reviewEndS)
  const reviewOffsetS = useAppStore((s) => s.reviewOffsetS)

  if (paused) {
    const startS = reviewWindowStart(reviewEndS, windowSeconds, reviewOffsetS, BUFFER_SECONDS)
    return (
      <p className="review-status" data-testid="review-status">
        <span className="paused-chip">Paused</span>
        <span>
          Viewing {startS.toFixed(1)}–{(startS + windowSeconds).toFixed(1)} s
          {reviewOffsetS > 0 ? ` · ${reviewOffsetS.toFixed(1)} s before the pause` : ''}
        </span>
        {running && <span className="review-hint">Acquisition and recording continue.</span>}
        <button type="button" className="icon-button" onClick={resumeDisplay}>
          {running ? 'Back to live' : 'Back to the end'}
        </button>
      </p>
    )
  }

  return (
    <p className="review-status" data-testid="review-status">
      <span>{running ? `Live · last ${windowSeconds} s` : `Last ${windowSeconds} s`}</span>
      <span className="review-hint">
        Drag the plot to look back, scroll or pinch to zoom
        {running ? ', double-click for live.' : '.'}
      </span>
    </p>
  )
}
