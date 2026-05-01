import { io, Socket } from 'socket.io-client'
import { WebSocketEvents } from '@/types'

class WebSocketClient {
  private socket: Socket | null = null
  private reconnectAttempts = 0
  private maxReconnectAttempts = 5
  private reconnectDelay = 1000
  private isConnecting = false

  constructor() {
    this.connect()
  }

  private connect() {
    if (this.isConnecting || this.socket?.connected) {
      return
    }

    this.isConnecting = true
    const wsUrl = process.env.NEXT_PUBLIC_WEBSOCKET_URL || 'ws://localhost:3001'

    this.socket = io(wsUrl, {
      transports: ['websocket'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: this.maxReconnectAttempts,
      reconnectionDelay: this.reconnectDelay,
    })

    this.setupEventHandlers()
  }

  private setupEventHandlers() {
    if (!this.socket) return

    this.socket.on('connect', () => {
      this.isConnecting = false
      this.reconnectAttempts = 0
    })

    this.socket.on('disconnect', (reason) => {
      this.isConnecting = false
      
      if (reason === 'io server disconnect') {
        // Server initiated disconnect, reconnect manually
        this.reconnect()
      }
    })

    this.socket.on('connect_error', (error) => {
      console.error('WebSocket connection error:', error)
      this.isConnecting = false
      this.handleReconnect()
    })

    this.socket.on('reconnect', () => {
      this.reconnectAttempts = 0
    })

    this.socket.on('reconnect_error', (error) => {
      console.error('WebSocket reconnection error:', error)
      this.handleReconnect()
    })

    this.socket.on('reconnect_failed', () => {
      console.error('WebSocket reconnection failed after maximum attempts')
      this.isConnecting = false
    })
  }

  private handleReconnect() {
    this.reconnectAttempts++
    
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.error('Maximum reconnection attempts reached')
      return
    }

    const delay = this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1)
    setTimeout(() => {
      this.reconnect()
    }, delay)
  }

  private reconnect() {
    if (this.socket) {
      this.socket.disconnect()
      this.socket = null
    }
    this.connect()
  }

  // Subscribe to specific events
  public subscribe<K extends keyof WebSocketEvents>(
    event: K,
    callback: (data: WebSocketEvents[K]) => void
  ): () => void {
    if (!this.socket) {
      console.warn('WebSocket not connected, cannot subscribe to event:', event)
      return () => {}
    }

    this.socket.on(event as string, callback)

    // Return unsubscribe function
    return () => {
      if (this.socket) {
        this.socket.off(event as string, callback)
      }
    }
  }

  // Subscribe to portfolio updates for a specific fund
  public subscribeToPortfolio(
    fundId: string,
    callbacks: {
      onNavUpdate?: (data: WebSocketEvents['portfolio.nav.update']) => void
      onAllocationUpdate?: (data: WebSocketEvents['portfolio.allocation.update']) => void
    }
  ): () => void {
    const unsubscribers: Array<() => void> = []

    if (callbacks.onNavUpdate) {
      const unsubNav = this.subscribe('portfolio.nav.update', (data) => {
        if (data.fundId === fundId) {
          callbacks.onNavUpdate!(data)
        }
      })
      unsubscribers.push(unsubNav)
    }

    if (callbacks.onAllocationUpdate) {
      const unsubAllocation = this.subscribe('portfolio.allocation.update', (data) => {
        if (data.fundId === fundId) {
          callbacks.onAllocationUpdate!(data)
        }
      })
      unsubscribers.push(unsubAllocation)
    }

    // Join fund-specific room
    this.joinRoom(`fund:${fundId}`)

    // Return function to unsubscribe from all events and leave room
    return () => {
      unsubscribers.forEach(unsub => unsub())
      this.leaveRoom(`fund:${fundId}`)
    }
  }

  // Subscribe to price updates for specific symbols
  public subscribeToPrices(
    symbols: string[],
    callback: (data: WebSocketEvents['price.update']) => void
  ): () => void {
    const unsubscribe = this.subscribe('price.update', (data) => {
      if (symbols.includes(data.symbol)) {
        callback(data)
      }
    })

    // Join price rooms for each symbol
    symbols.forEach(symbol => {
      this.joinRoom(`price:${symbol}`)
    })

    return () => {
      unsubscribe()
      symbols.forEach(symbol => {
        this.leaveRoom(`price:${symbol}`)
      })
    }
  }

  // Subscribe to user notifications
  public subscribeToNotifications(
    userId: string,
    callback: (data: WebSocketEvents['notification']) => void
  ): () => void {
    const unsubscribe = this.subscribe('notification', (data) => {
      if (data.userId === userId) {
        callback(data)
      }
    })

    this.joinRoom(`user:${userId}`)

    return () => {
      unsubscribe()
      this.leaveRoom(`user:${userId}`)
    }
  }

  // Join a specific room
  public joinRoom(room: string): void {
    if (this.socket?.connected) {
      this.socket.emit('join', room)
    }
  }

  // Leave a specific room
  public leaveRoom(room: string): void {
    if (this.socket?.connected) {
      this.socket.emit('leave', room)
    }
  }

  // Send a message to the server
  public emit(event: string, data: any): void {
    if (this.socket?.connected) {
      this.socket.emit(event, data)
    } else {
      console.warn('WebSocket not connected, cannot emit event:', event)
    }
  }

  // Get connection status
  public isConnected(): boolean {
    return this.socket?.connected || false
  }

  // Get connection state
  public getConnectionState(): 'connected' | 'connecting' | 'disconnected' {
    if (this.socket?.connected) return 'connected'
    if (this.isConnecting) return 'connecting'
    return 'disconnected'
  }

  // Manually disconnect
  public disconnect(): void {
    if (this.socket) {
      this.socket.disconnect()
      this.socket = null
    }
    this.isConnecting = false
    this.reconnectAttempts = 0
  }

  // Force reconnection
  public forceReconnect(): void {
    this.reconnectAttempts = 0
    this.reconnect()
  }
}

// Singleton instance
let wsClient: WebSocketClient | null = null

export function getWebSocketClient(): WebSocketClient {
  if (!wsClient) {
    wsClient = new WebSocketClient()
  }
  return wsClient
}

// React hook for WebSocket connection status
export function useWebSocketStatus() {
  const client = getWebSocketClient()
  return {
    isConnected: client.isConnected(),
    connectionState: client.getConnectionState(),
    forceReconnect: () => client.forceReconnect(),
  }
}

export default WebSocketClient