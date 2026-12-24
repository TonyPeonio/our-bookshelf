import { Component, type ReactNode } from 'react'

/** If a screen can't be drawn, say so kindly instead of leaving a blank page. The books are safe on the server. */
export class Fallen extends Component<{ children: ReactNode }, { fell: boolean }> {
  state = { fell: false }
  static getDerivedStateFromError = () => ({ fell: true })
  render() {
    if (!this.state.fell) return this.props.children
    return (
      <div className="quiet-page" role="alert">
        <p>Something fell off the shelf. Your books are safe.</p>
        <button type="button" className="btn btn-main" onClick={() => location.reload()}>Set it straight</button>
      </div>
    )
  }
}
