import { Component, NgZone, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatchStreamService } from './services/match-stream.service';
import { AskResponse } from './models/krikbuzz.models';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './app.html',
})
export class App implements OnInit {
  stream = inject(MatchStreamService);
  private zone = inject(NgZone);

  activeTab = signal<'feed' | 'predict' | 'chat' | 'ask'>('feed');

  // Computed helpers for template
  reversedBalls = computed(() => [...this.stream.balls()].reverse());
  recentSix = computed(() => this.stream.balls().slice(-6));
  currentOverNum = computed(() => {
    const overs = this.stream.match()?.overs;
    if (!overs) return 1;
    return Math.floor(Number(overs.split('.')[0] || 0)) + 1;
  });

  // Auth modal state
  showAuth = signal(false);
  authMode = signal<'login' | 'signup'>('login');
  authName = '';
  authEmail = '';
  authPassword = '';
  authError = signal('');

  // Predictions, Chat & Ask state
  predStatus = signal('');
  chatInput = '';
  chatError = signal('');
  question = '';
  askResult = signal<AskResponse | null>(null);
  asking = signal(false);
  listening = signal(false);

  ngOnInit(): void {
    this.stream.start();
  }

  async handleAuth(): Promise<void> {
    this.authError.set('');
    try {
      if (this.authMode() === 'login') {
        await this.stream.login(this.authEmail, this.authPassword);
      } else {
        await this.stream.signup(this.authName, this.authEmail, this.authPassword);
      }
      this.showAuth.set(false);
      this.authName = '';
      this.authEmail = '';
      this.authPassword = '';
    } catch (err: any) {
      this.authError.set(err?.error?.error || 'Authentication failed.');
    }
  }

  async submitPrediction(bucket: string): Promise<void> {
    if (!this.stream.user()) {
      this.showAuth.set(true);
      return;
    }

    const targetOver = this.currentOverNum() + 1;
    const innings = this.stream.match()?.currentInnings ?? 1;
    this.predStatus.set('Submitting...');

    try {
      await this.stream.submitPrediction(innings, targetOver, bucket);
      this.predStatus.set(`Locked in "${bucket}" for Over ${targetOver}!`);
    } catch (err: any) {
      this.predStatus.set(err?.error?.error || 'Could not submit prediction.');
    }
  }

  async sendChat(): Promise<void> {
    if (!this.stream.user()) {
      this.showAuth.set(true);
      return;
    }
    if (!this.chatInput.trim()) return;

    this.chatError.set('');
    try {
      await this.stream.sendChat(this.chatInput);
      this.chatInput = '';
    } catch (err: any) {
      this.chatError.set(err?.error?.error || 'Message blocked or rate-limited.');
    }
  }

  async askMatch(overrideQuestion?: string): Promise<void> {
    const q = (overrideQuestion ?? this.question).trim();
    if (!q) return;

    this.asking.set(true);
    this.askResult.set(null);

    try {
      const res = await this.stream.askMatch(q);
      this.askResult.set(res);
    } finally {
      this.asking.set(false);
    }
  }

  startVoiceAsk(): void {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert('Speech recognition is not supported in this browser. Try Chrome or Edge.');
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;

    recognition.onstart = () => this.zone.run(() => this.listening.set(true));
    recognition.onend = () => this.zone.run(() => this.listening.set(false));
    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      this.zone.run(() => {
        this.question = transcript;
        this.askMatch(transcript);
      });
    };

    recognition.start();
  }
}
