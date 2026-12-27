import { Injectable, inject, signal, effect } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { API_BASE, WS_BASE } from '../config';
import {
  AskResponse,
  AuthResponse,
  Ball,
  ChatMessage,
  LeaderboardEntry,
  MatchSummary,
  UserDto,
} from '../models/krikbuzz.models';

const CACHE_KEY = 'krikbuzz_offline_cache_demo';

@Injectable({ providedIn: 'root' })
export class MatchStreamService {
  private http = inject(HttpClient);

  // Reactive state signals
  match = signal<MatchSummary | null>(null);
  balls = signal<Ball[]>([]);
  chat = signal<ChatMessage[]>([]);
  leaderboard = signal<LeaderboardEntry[]>([]);
  wsConnected = signal<boolean>(false);
  isOffline = signal<boolean>(!navigator.onLine);
  notifEnabled = signal<boolean>(
    typeof Notification !== 'undefined' &&
      Notification.permission === 'granted' &&
      localStorage.getItem('kb_wicket_alerts') !== 'false'
  );

  user = signal<UserDto | null>(this.loadSavedUser());

  private lastSeq = 0;
  private ws?: WebSocket;
  private reconnectTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    this.hydrateOfflineCache();
    this.setupNetworkListeners();

    // Auto-persist latest scorecard & balls for offline PWA use
    effect(() => {
      const m = this.match();
      const b = this.balls();
      if (m) {
        localStorage.setItem(CACHE_KEY, JSON.stringify({ match: m, balls: b }));
      }
    });
  }

  async start(): Promise<void> {
    await this.fetchInitialSnapshot();
    this.connectWebSocket();
  }

  private hydrateOfflineCache(): void {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (parsed.match) {
        this.match.set(parsed.match);
        this.lastSeq = parsed.match.lastSeq || 0;
      }
      if (Array.isArray(parsed.balls)) {
        this.balls.set(parsed.balls);
      }
    } catch {
      // Ignore malformed cache
    }
  }

  private setupNetworkListeners(): void {
    window.addEventListener('online', () => this.isOffline.set(false));
    window.addEventListener('offline', () => this.isOffline.set(true));
  }

  private async fetchInitialSnapshot(): Promise<void> {
    try {
      const [matchData, chatData, lbData] = await Promise.all([
        firstValueFrom(
          this.http.get<{ match: MatchSummary; recentBalls: Ball[] }>(`${API_BASE}/api/matches/demo`)
        ),
        firstValueFrom(this.http.get<ChatMessage[]>(`${API_BASE}/api/matches/demo/chat`)),
        firstValueFrom(this.http.get<LeaderboardEntry[]>(`${API_BASE}/api/matches/demo/leaderboard`)),
      ]);

      this.match.set(matchData.match);
      this.balls.set(matchData.recentBalls || []);
      this.lastSeq = matchData.match.lastSeq;
      this.chat.set(chatData || []);
      this.leaderboard.set(lbData || []);
    } catch {
      // Offline mode uses hydrated cache
    }
  }

  private connectWebSocket(): void {
    clearTimeout(this.reconnectTimer);
    this.ws = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${this.lastSeq}`);

    this.ws.onopen = () => this.wsConnected.set(true);

    this.ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);

      if (msg.type === 'ball') {
        this.lastSeq = Math.max(this.lastSeq, msg.seq);

        this.balls.update((prev) => {
          if (prev.some((b) => b.seq === msg.seq)) return prev;
          return [...prev.slice(-29), msg.data as Ball];
        });

        if (msg.score) {
          this.match.update((prev) =>
            prev
              ? { ...prev, ...msg.score, lastSeq: msg.seq }
              : {
                  id: 'demo',
                  teamA: 'India',
                  teamB: 'Australia',
                  status: 'live',
                  currentInnings: 1,
                  ...msg.score,
                  lastSeq: msg.seq,
                }
          );
        }

        // Bonus 1: Wicket Push Notification
        if (msg.data?.isWicket && this.notifEnabled()) {
          this.triggerNotification(
            'WICKET! Krikbuzz Live',
            `${msg.data.batter} is OUT (${msg.data.wicketType}) b ${msg.data.bowler}!`
          );
        }
      } else if (msg.type === 'commentary') {
        this.balls.update((prev) =>
          prev.map((b) => (b.seq === msg.seq ? { ...b, commentary: msg.text } : b))
        );
      } else if (msg.type === 'chat') {
        this.chat.update((prev) => [...prev.slice(-49), msg.data as ChatMessage]);
      } else if (msg.type === 'leaderboard') {
        this.leaderboard.set(msg.leaderboard || []);
      }
    };

    this.ws.onclose = () => {
      this.wsConnected.set(false);
      this.reconnectTimer = setTimeout(() => this.connectWebSocket(), 2500);
    };
  }

  private async triggerNotification(title: string, body: string): Promise<void> {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;

    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.showNotification(title, { body, tag: 'krikbuzz-wicket' });
          return;
        }
      }
      new Notification(title, { body });
    } catch {
      new Notification(title, { body });
    }
  }

  async enableWicketAlerts(): Promise<void> {
    if (typeof Notification === 'undefined') {
      alert('Notifications are not supported in this browser.');
      return;
    }

    if (this.notifEnabled()) {
      this.notifEnabled.set(false);
      localStorage.setItem('kb_wicket_alerts', 'false');
      return;
    }

    const perm =
      Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission();

    if (perm !== 'granted') {
      alert('Browser notifications are blocked. Click the lock/tune icon next to the URL bar and set Notifications to Allow.');
      return;
    }

    this.notifEnabled.set(true);
    localStorage.setItem('kb_wicket_alerts', 'true');

    await this.triggerNotification(
      '🔔 Wicket Alerts Enabled',
      'You will receive live push notifications whenever a wicket falls!'
    );
  }

  // Auth helpers
  async login(email: string, password: string): Promise<void> {
    const res = await firstValueFrom(
      this.http.post<AuthResponse>(`${API_BASE}/api/auth/login`, { email, password })
    );
    this.saveSession(res);
  }

  async signup(name: string, email: string, password: string): Promise<void> {
    const res = await firstValueFrom(
      this.http.post<AuthResponse>(`${API_BASE}/api/auth/signup`, { name, email, password })
    );
    this.saveSession(res);
  }

  logout(): void {
    localStorage.removeItem('kb_token');
    localStorage.removeItem('kb_user');
    this.user.set(null);
  }

  private saveSession(res: AuthResponse): void {
    localStorage.setItem('kb_token', res.token);
    localStorage.setItem('kb_user', JSON.stringify(res.user));
    this.user.set(res.user);
  }

  private loadSavedUser(): UserDto | null {
    const raw = localStorage.getItem('kb_user');
    return raw ? JSON.parse(raw) : null;
  }

  // Predictions, Chat & Ask endpoints
  submitPrediction(innings: number, over: number, bucket: string) {
    return firstValueFrom(
      this.http.post(`${API_BASE}/api/matches/demo/predictions`, { innings, over, bucket })
    );
  }

  sendChat(text: string) {
    return firstValueFrom(this.http.post(`${API_BASE}/api/matches/demo/chat`, { text }));
  }

  askMatch(question: string) {
    return firstValueFrom(
      this.http.post<AskResponse>(`${API_BASE}/api/matches/demo/ask`, { question })
    );
  }
}
