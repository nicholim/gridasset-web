/**
 * WebSocket Service
 * 
 * Provides WebSocket connection management with automatic reconnection,
 * real-time broadcasting, and metrics tracking for client-side connections.
 * 
 * Requirements: 7.1, 7.7
 */

import { io, Socket } from 'socket.io-client';

export interface WebSocketMetrics {
  connectionsCount: number;
  messagesPerSecond: number;
  averageLatency: number;
  reconnectionAttempts: number;
  lastConnectionTime: Date | null;
  connectionStatus: 'connected' | 'disconnected' | 'connecting' | 'reconnecting';
}

export interface ConnectionConfig {
  url: string;
  options?: {
    autoConnect?: boolean;
    reconnection?: boolean;
    reconnectionAttempts?: number;
    reconnectionDelay?: number;
    timeout?: number;
  };
}

export class WebSocketService {
  private socket: Socket | null = null;
  private metrics: WebSocketMetrics;
  private messageCount = 0;
  private latencySum = 0;
  private latencyCount = 0;
  private reconnectionAttempts = 0;
  private eventHandlers: Map<string, Function[]> = new Map();

  constructor() {
    this.metrics = {
      connectionsCount: 0,
      messagesPerSecond: 0,
      averageLatency: 0,
      reconnectionAttempts: 0,
      lastConnectionTime: null,
      connectionStatus: 'disconnected'
    };

    // Track messages per second
    setInterval(() => {
      this.metrics.messagesPerSecond = this.messageCount;
      this.messageCount = 0;
    }, 1000);
  }

  /**
   * Connect to WebSocket server
   */
  connect(config: ConnectionConfig): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        this.metrics.connectionStatus = 'connecting';

        const defaultOptions = {
          autoConnect: true,
          reconnection: true,
          reconnectionAttempts: 5,
          reconnectionDelay: 1000,
          timeout: 20000
        };

        this.socket = io(config.url, {
          ...defaultOptions,
          ...config.options
        });

        this.setupEventHandlers();

        this.socket.on('connect', () => {
          this.metrics.connectionStatus = 'connected';
          this.metrics.connectionsCount++;
          this.metrics.lastConnectionTime = new Date();
          this.reconnectionAttempts = 0;
          resolve();
        });

        this.socket.on('connect_error', (error) => {
          this.metrics.connectionStatus = 'disconnected';
          reject(error);
        });

        this.socket.on('disconnect', () => {
          this.metrics.connectionStatus = 'disconnected';
        });

        this.socket.on('reconnect_attempt', (attemptNumber) => {
          this.metrics.connectionStatus = 'reconnecting';
          this.reconnectionAttempts = attemptNumber;
          this.metrics.reconnectionAttempts = attemptNumber;
        });

        this.socket.on('reconnect', () => {
          this.metrics.connectionStatus = 'connected';
          this.metrics.connectionsCount++;
          this.metrics.lastConnectionTime = new Date();
        });

      } catch (error) {
        this.metrics.connectionStatus = 'disconnected';
        reject(error);
      }
    });
  }

  /**
   * Disconnect from WebSocket server
   */
  disconnect(): void {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
      this.metrics.connectionStatus = 'disconnected';
    }
  }

  /**
   * Subscribe to WebSocket events
   */
  on(event: string, handler: Function): void {
    if (!this.eventHandlers.has(event)) {
      this.eventHandlers.set(event, []);
    }
    this.eventHandlers.get(event)!.push(handler);

    if (this.socket) {
      this.socket.on(event, handler as any);
    }
  }

  /**
   * Unsubscribe from WebSocket events
   */
  off(event: string, handler?: Function): void {
    if (handler) {
      const handlers = this.eventHandlers.get(event);
      if (handlers) {
        const index = handlers.indexOf(handler);
        if (index > -1) {
          handlers.splice(index, 1);
        }
      }
      if (this.socket) {
        this.socket.off(event, handler as any);
      }
    } else {
      this.eventHandlers.delete(event);
      if (this.socket) {
        this.socket.off(event);
      }
    }
  }

  /**
   * Emit event to server
   */
  emit(event: string, data?: any): void {
    if (this.socket && this.socket.connected) {
      const startTime = Date.now();
      
      this.socket.emit(event, data, (response?: any) => {
        const latency = Date.now() - startTime;
        this.updateLatencyMetrics(latency);
      });

      this.messageCount++;
    } else {
      console.warn('WebSocket not connected. Cannot emit event:', event);
    }
  }

  /**
   * Subscribe to portfolio updates for a specific fund
   */
  subscribeToPortfolioUpdates(fundId: string, callback: (data: any) => void): void {
    this.on(`portfolio.${fundId}.update`, callback);
    this.emit('subscribe', { type: 'portfolio', fundId });
  }

  /**
   * Subscribe to price updates for specific symbols
   */
  subscribeToPriceUpdates(symbols: string[], callback: (data: any) => void): void {
    symbols.forEach(symbol => {
      this.on(`price.${symbol}.update`, callback);
    });
    this.emit('subscribe', { type: 'prices', symbols });
  }

  /**
   * Subscribe to transaction updates for a specific fund
   */
  subscribeToTransactionUpdates(fundId: string, callback: (data: any) => void): void {
    this.on(`transaction.${fundId}.new`, callback);
    this.emit('subscribe', { type: 'transactions', fundId });
  }

  /**
   * Subscribe to notifications for a specific user
   */
  subscribeToNotifications(userId: string, callback: (data: any) => void): void {
    this.on(`notification.${userId}`, callback);
    this.emit('subscribe', { type: 'notifications', userId });
  }

  /**
   * Unsubscribe from portfolio updates for a specific fund
   */
  unsubscribeFromPortfolioUpdates(fundId: string): void {
    this.off(`portfolio.${fundId}.update`);
    this.emit('unsubscribe', { type: 'portfolio', fundId });
  }

  /**
   * Unsubscribe from price updates for specific symbols
   */
  unsubscribeFromPriceUpdates(symbols: string[]): void {
    symbols.forEach(symbol => {
      this.off(`price.${symbol}.update`);
    });
    this.emit('unsubscribe', { type: 'prices', symbols });
  }

  /**
   * Unsubscribe from all updates for a specific fund
   */
  unsubscribeFromFund(fundId: string): void {
    this.off(`portfolio.${fundId}.update`);
    this.off(`transaction.${fundId}.new`);
    this.emit('unsubscribe', { type: 'fund', fundId });
  }

  /**
   * Get current connection metrics
   */
  getMetrics(): WebSocketMetrics {
    return { ...this.metrics };
  }

  /**
   * Check if WebSocket is connected
   */
  isConnected(): boolean {
    return this.socket?.connected || false;
  }

  /**
   * Get connection status
   */
  getConnectionStatus(): string {
    return this.metrics.connectionStatus;
  }

  /**
   * Setup internal event handlers
   */
  private setupEventHandlers(): void {
    if (!this.socket) return;

    // Re-register all event handlers after connection
    this.eventHandlers.forEach((handlers, event) => {
      handlers.forEach(handler => {
        this.socket!.on(event, handler as any);
      });
    });

    // Handle pong for latency measurement
    this.socket.on('pong', (latency: number) => {
      this.updateLatencyMetrics(latency);
    });
  }

  /**
   * Update latency metrics
   */
  private updateLatencyMetrics(latency: number): void {
    this.latencySum += latency;
    this.latencyCount++;
    this.metrics.averageLatency = this.latencySum / this.latencyCount;
  }

  /**
   * Send ping to measure latency
   */
  ping(): void {
    if (this.socket && this.socket.connected) {
      const startTime = Date.now();
      this.socket.emit('ping', startTime);
    }
  }

  /**
   * Start periodic ping for latency monitoring
   */
  startLatencyMonitoring(intervalMs: number = 30000): void {
    setInterval(() => {
      this.ping();
    }, intervalMs);
  }
}

// Export singleton instance
export const webSocketService = new WebSocketService();