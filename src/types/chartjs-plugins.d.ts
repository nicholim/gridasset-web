/**
 * Type declarations for Chart.js plugins
 */

declare module 'chartjs-plugin-crosshair' {
  import { Plugin } from 'chart.js'
  
  interface CrosshairOptions {
    line?: {
      color?: string
      width?: number
      dashPattern?: number[]
    }
    sync?: {
      enabled?: boolean
      group?: number
      suppressTooltips?: boolean
    }
    zoom?: {
      enabled?: boolean
    }
    snap?: {
      enabled?: boolean
    }
    callbacks?: {
      beforeZoom?: (start: any, end: any) => boolean
      afterZoom?: (start: any, end: any) => void
    }
  }

  declare const crosshairPlugin: Plugin<'line' | 'bar' | 'scatter', CrosshairOptions>
  export default crosshairPlugin
}

declare module 'chartjs-plugin-zoom' {
  import { Plugin } from 'chart.js'
  
  interface ZoomOptions {
    pan?: {
      enabled?: boolean
      mode?: string
      rangeMin?: any
      rangeMax?: any
      speed?: number
      threshold?: number
      onPan?: (context: any) => void
      onPanComplete?: (context: any) => void
    }
    zoom?: {
      wheel?: {
        enabled?: boolean
        speed?: number
      }
      pinch?: {
        enabled?: boolean
      }
      drag?: {
        enabled?: boolean
        backgroundColor?: string
        borderColor?: string
        borderWidth?: number
      }
      mode?: string
      rangeMin?: any
      rangeMax?: any
      speed?: number
      sensitivity?: number
      onZoom?: (context: any) => void
      onZoomComplete?: (context: any) => void
      onZoomRejected?: (context: any) => void
    }
    limits?: {
      x?: {
        min?: number
        max?: number
        minRange?: number
      }
      y?: {
        min?: number
        max?: number
        minRange?: number
      }
    }
  }

  declare const zoomPlugin: Plugin<'line' | 'bar' | 'scatter', ZoomOptions>
  export default zoomPlugin
}