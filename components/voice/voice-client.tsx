'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  Mic,
  MicOff,
  PhoneOff,
  Sparkles,
  AlertCircle,
  CheckCircle2,
  Baby,
} from 'lucide-react';
import { VoiceOrb, VoiceOrbState } from './voice-orb';
import { VoiceTranscript, TranscriptMessage } from './voice-transcript';
import { useChildren } from '@/components/child-context';
import { calculateBabyAge, calculatePostpartumAge } from '@/lib/age';
import { VoiceSessionLifecycle, type VoiceSessionEndReason } from '@/lib/voice-session';

// Suggested quick prompts for the voice companion
const VOICE_SUGGESTIONS = [
  { label: 'Ava’s Feeding Today', text: 'What did Ava eat today?' },
  { label: 'Log 120 ml for Ava', text: 'Log 120 ml of formula for Ava.' },
  { label: 'Check Mira’s Status', text: 'How is Mira doing today?' },
  { label: 'My Water Intake', text: 'How much water have I logged today?' },
  { label: 'Log 400 ml Water', text: 'I drank 400 ml of water.' },
  { label: 'Open Baby Journey', text: 'Take me to the baby journey.' },
];

interface VapiClientInstance {
  on: (event: string, callback: (...args: unknown[]) => void) => void;
  start: (assistantIdOrConfig: string | Record<string, unknown>, overrides?: Record<string, unknown>) => Promise<unknown | null>;
  stop: () => Promise<void>;
  setMuted: (muted: boolean) => void;
  isMuted: () => boolean;
  send: (message: unknown) => void;
}

interface VapiToolCall {
  id?: string;
  name?: string;
  parameters?: Record<string, unknown> | string;
  function?: {
    name?: string;
    arguments?: string | Record<string, unknown>;
  };
}

interface VapiMessage {
  type?: string;
  transcriptType?: string;
  role?: string;
  transcript?: string;
  functionCall?: VapiToolCall;
  toolCalls?: VapiToolCall[];
  toolCallList?: VapiToolCall[];
}

const CLIENT_VOICE_TOOLS = [
  { type: 'function', function: { name: 'getChildFoodLogs', description: 'Retrieve this child’s recorded feeds, scanned meals, and food introductions for a date. Use a child ID returned by get_children; never infer missing records.', parameters: { type: 'object', properties: { childId: { type: 'string' }, date: { type: 'string', description: 'Local calendar date in YYYY-MM-DD format; omit for today.' } }, required: ['childId'] } } },
  { type: 'function', function: { name: 'getHydrationLogs', description: 'Retrieve the signed-in mother’s hydration entries for a date. Omit date for today.', parameters: { type: 'object', properties: { date: { type: 'string', description: 'Local calendar date in YYYY-MM-DD format.' } } } } },
  { type: 'function', function: { name: 'getChildDailySummary', description: 'Summarize this child’s recorded feeding, food, and scanned meal activity for a date. Use a child ID returned by get_children.', parameters: { type: 'object', properties: { childId: { type: 'string' }, date: { type: 'string', description: 'Local calendar date in YYYY-MM-DD format; omit for today.' } }, required: ['childId'] } } },
  { type: 'function', function: { name: 'getLastFeeding', description: 'Retrieve the most recent recorded feeding for a child. Use a child ID returned by get_children.', parameters: { type: 'object', properties: { childId: { type: 'string' } }, required: ['childId'] } } },
  { type: 'function', function: { name: 'get_children', description: 'List the signed-in user’s registered children.', parameters: { type: 'object', properties: {} } } },
  { type: 'function', function: { name: 'get_todays_feeding_summary', description: 'Retrieve today’s feeding records for one registered child. Always provide the child name when multiple children are registered.', parameters: { type: 'object', properties: { child_name: { type: 'string' } }, required: ['child_name'] } } },
  { type: 'function', function: { name: 'get_feeding_history', description: 'Retrieve recent feeding records for one registered child. Always provide the child name when multiple children are registered.', parameters: { type: 'object', properties: { child_name: { type: 'string' }, limit: { type: 'number' } }, required: ['child_name'] } } },
  { type: 'function', function: { name: 'get_hydration', description: 'Retrieve the signed-in mother’s hydration entries for today.', parameters: { type: 'object', properties: {} } } },
  { type: 'function', function: { name: 'get_recent_meals', description: 'Retrieve the signed-in mother’s saved meal records.', parameters: { type: 'object', properties: {} } } },
  { type: 'function', function: { name: 'log_feeding', description: 'Log a feeding for one registered child after the user clearly requests it.', parameters: { type: 'object', properties: { child_name: { type: 'string' }, feeding_type: { type: 'string', enum: ['breastfeeding', 'expressed', 'formula', 'solids'] }, amount_ml: { type: 'number' }, duration_minutes: { type: 'number' }, food_name: { type: 'string' }, notes: { type: 'string' } }, required: ['child_name', 'feeding_type'] } } },
  { type: 'function', function: { name: 'log_hydration', description: 'Log a hydration entry after the user clearly requests it.', parameters: { type: 'object', properties: { amount_ml: { type: 'number' }, beverage_type: { type: 'string' } }, required: ['amount_ml'] } } },
  { type: 'function', function: { name: 'navigate_to_section', description: 'Open a screen when the user asks to navigate.', parameters: { type: 'object', properties: { section: { type: 'string', enum: ['dashboard', 'scanner', 'journey', 'feeding', 'wellness', 'hydration', 'nutrition', 'history', 'profile', 'settings'] }, target_child: { type: 'string' } }, required: ['section'] } } },
];

interface ToolExecutionResult {
  success: boolean;
  demo?: boolean;
  message?: string;
  error?: string;
  childName?: string;
  data?: unknown;
  feeds?: Array<{ feeding_type: string; amount_ml?: number; food_name?: string }>;
}

export function VoiceClient() {
  const router = useRouter();
  const childCtx = useChildren();

  // Voice session state
  const [orbState, setOrbState] = useState<VoiceOrbState>('idle');
  const [volumeLevel, setVolumeLevel] = useState<number>(0);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [transcriptMessages, setTranscriptMessages] = useState<TranscriptMessage[]>([]);
  const [isVapiActive, setIsVapiActive] = useState<boolean>(false);
  const [hasMicPermission, setHasMicPermission] = useState<boolean | null>(null);
  const [voiceLifecycle] = useState(() => new VoiceSessionLifecycle());

  // References to dynamic Vapi instance and audio cleanup
  const vapiRef = useRef<VapiClientInstance | null>(null);
  const startAttemptRef = useRef(0);
  const micActivityReportedRef = useRef(false);
  const micPermissionDeniedRef = useRef(false);
  const seenToolCallsRef = useRef(new Set<string>());
  const resetTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Current authenticated / demo context
  const {
    motherName,
    postpartumDate,
    feedingMethod,
    dietaryRestrictions,
    motherComplications,
    children,
  } = childCtx;

  const postpartumAge = calculatePostpartumAge(postpartumDate);

  // Helper to format timestamp
  const getNowFormatted = () => {
    const d = new Date();
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  // Add message to transcript
  const addTranscript = useCallback((role: 'user' | 'assistant' | 'system', content: string, toolCallName?: string) => {
    setTranscriptMessages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        role,
        content,
        timestamp: getNowFormatted(),
        toolCallName,
      },
    ]);
  }, []);

  // Execute tool on backend
  const executeTool = useCallback(
    async (toolName: string, parameters: Record<string, unknown>): Promise<ToolExecutionResult> => {
      try {
        // Special client-side tool: navigate_to_section
        if (toolName === 'navigate_to_section') {
          const section = typeof parameters.section === 'string' ? parameters.section : 'dashboard';
          const routeMap: Record<string, string> = {
            dashboard: '/dashboard',
            scanner: '/scanner',
            journey: '/journey',
            feeding: '/feeding',
            wellness: '/wellness',
            hydration: '/hydration',
            nutrition: '/nutrition',
            history: '/history',
            profile: '/profile',
            settings: '/settings',
          };
          const targetPath = routeMap[section] || '/dashboard';
          addTranscript('system', `Navigating to ${section}...`, 'navigate_to_section');
          router.push(targetPath);
          return { success: true, message: `Navigated to ${section}` };
        }

        const res = await fetch('/api/voice/tools', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            toolName,
            parameters,
            clientContext: {
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            },
          }),
        });

        const data: ToolExecutionResult = await res.json();
        return data;
      } catch (err) {
        console.error(`Tool ${toolName} execution error:`, err);
        return { success: false, error: 'Network failure during tool execution' };
      }
    },
    [router, addTranscript]
  );

  // Finish once. A remote call-end means Daily has already ended the room, so
  // only an explicit user action should ask Vapi to stop the call.
  const finishConversation = useCallback((reason: VoiceSessionEndReason) => {
    const completion = voiceLifecycle.finish(reason);
    if (!completion) return;

    setOrbState('disconnected');
    setIsVapiActive(false);
    setIsMuted(false);
    setVolumeLevel(0);

    const vapiInstance = vapiRef.current;
    vapiRef.current = null;
    if (completion.stopCall && vapiInstance) {
      void vapiInstance.stop().catch((err: unknown) => {
        console.warn('Vapi stop error:', err);
      });
    }

    addTranscript('system', 'Voice session ended.');
    if (resetTimeoutRef.current) clearTimeout(resetTimeoutRef.current);
    resetTimeoutRef.current = setTimeout(() => {
      setOrbState('idle');
    }, 1500);
  }, [addTranscript, voiceLifecycle]);

  const handleEndConversation = useCallback(() => finishConversation('user'), [finishConversation]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      startAttemptRef.current += 1;
      voiceLifecycle.cancel();
      const vapiInstance = vapiRef.current;
      vapiRef.current = null;
      if (vapiInstance) void vapiInstance.stop().catch(() => {});
      if (resetTimeoutRef.current) clearTimeout(resetTimeoutRef.current);
    };
  }, [voiceLifecycle]);

  // Lazy initialize Vapi on explicit user button click
  const handleStartConversation = async () => {
    if (!voiceLifecycle.begin()) return;
    const attemptId = ++startAttemptRef.current;
    if (resetTimeoutRef.current) clearTimeout(resetTimeoutRef.current);
    resetTimeoutRef.current = null;
    setErrorMessage('');
    setOrbState('connecting');
    micActivityReportedRef.current = false;
    micPermissionDeniedRef.current = false;
    seenToolCallsRef.current.clear();

    try {
      // Vapi owns microphone acquisition for the Daily/WebRTC call. A separate
      // getUserMedia stream here creates a second track and can race device setup.
      const configRes = await fetch('/api/voice/config');
      if (attemptId !== startAttemptRef.current) return;
      const vapiConfig = configRes.ok ? await configRes.json() : { publicKey: '', assistantId: '', configured: false };

      // Dynamically import @vapi-ai/web (lazy bundle loading).
      const { default: Vapi } = await import('@vapi-ai/web');
      if (attemptId !== startAttemptRef.current) return;

      const publicKey = vapiConfig.publicKey || process.env.NEXT_PUBLIC_VAPI_PUBLIC_KEY || '';
      const assistantId = vapiConfig.assistantId || '';

      // If keys are provided, connect to live Vapi Web SDK
      if (publicKey && publicKey.trim() !== '') {
        const vapiInstance = new Vapi(publicKey) as unknown as VapiClientInstance;
        vapiRef.current = vapiInstance;

        // Subscribe to Vapi events
        vapiInstance.on('call-start', () => {
          if (vapiRef.current !== vapiInstance) return;
          voiceLifecycle.connected();
          setIsVapiActive(true);
          setHasMicPermission(true);
          setIsMuted(vapiInstance.isMuted());
          setOrbState('listening');
          addTranscript('system', 'Connected to Mom’s Magic Voice AI.');
        });

        vapiInstance.on('call-start-progress', (rawEvent: unknown) => {
          if (vapiRef.current !== vapiInstance) return;
          const event = rawEvent as { stage?: unknown; status?: unknown };
          // Log only lifecycle metadata; never log transcripts, tool parameters,
          // profile values, credentials, or raw SDK events.
          console.info('[voice] start progress', {
            stage: typeof event?.stage === 'string' ? event.stage : 'unknown',
            status: typeof event?.status === 'string' ? event.status : 'unknown',
          });
        });

        vapiInstance.on('call-start-failed', (rawEvent: unknown) => {
          if (vapiRef.current !== vapiInstance) return;
          const event = rawEvent as { stage?: unknown; error?: unknown };
          const stage = typeof event?.stage === 'string' ? event.stage : 'unknown';
          console.error('[voice] call start failed', {
            stage,
          });
          const microphoneDenied = stage === 'microphone-preflight';
          if (microphoneDenied) {
            micPermissionDeniedRef.current = true;
            setHasMicPermission(false);
            setErrorMessage('Microphone permission was denied. Please allow microphone access in your browser.');
          } else {
            setErrorMessage('Could not connect to the voice service. Check microphone permission and try again.');
          }
        });

        vapiInstance.on('call-end', () => {
          if (vapiRef.current !== vapiInstance) return;
          finishConversation('remote');
        });

        vapiInstance.on('speech-start', () => {
          if (vapiRef.current !== vapiInstance) return;
          setOrbState('speaking');
        });

        vapiInstance.on('speech-end', () => {
          if (vapiRef.current !== vapiInstance) return;
          setOrbState('listening');
        });

        vapiInstance.on('volume-level', (vol: unknown) => {
          if (vapiRef.current !== vapiInstance) return;
          setVolumeLevel(typeof vol === 'number' ? vol : 0);
        });

        // Observe the local track separately from the assistant's remote audio.
        // This distinguishes “the call is connected” from “the mic is sending”.
        vapiInstance.on('local-volume-level', (vol: unknown) => {
          if (vapiRef.current !== vapiInstance) return;
          const level = typeof vol === 'number' ? vol : 0;
          if (level > 0.035 && !micActivityReportedRef.current) {
            micActivityReportedRef.current = true;
            console.info('[voice] local microphone audio detected');
          }
          setVolumeLevel((current) => current === 0 || level > current ? level : current);
        });

        vapiInstance.on('message', async (rawMsg: unknown) => {
          const message = rawMsg as VapiMessage;
          // Transcript message
          if (vapiRef.current !== vapiInstance) return;
          if (message?.type === 'transcript') {
            if (message.transcriptType === 'final') {
              if (message.role === 'user' && message.transcript) {
                console.info('[voice] final transcript received', { role: 'user', characterCount: message.transcript.length });
                addTranscript('user', message.transcript);
              } else if (message.role === 'assistant' && message.transcript) {
                console.info('[voice] assistant transcript received', { characterCount: message.transcript.length });
                addTranscript('assistant', message.transcript);
              }
            }
          }

          // Function/tool call message
          if (message?.type === 'function-call' || message?.type === 'tool-calls') {
            const toolCalls = message.toolCallList || message.toolCalls || (message.functionCall ? [message.functionCall] : []);
            for (const call of toolCalls) {
              if (vapiRef.current !== vapiInstance) return;
              const name = call.name || call.function?.name || '';
              console.info('[voice] tool requested', { tool: name || 'unknown' });
              if (call.id && seenToolCallsRef.current.has(call.id)) continue;
              if (call.id) seenToolCallsRef.current.add(call.id);
              try {
                const rawArgs = call.parameters || call.function?.arguments || {};
                const parsed = typeof rawArgs === 'string' ? JSON.parse(rawArgs) : rawArgs;
                const params = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
                  ? parsed as Record<string, unknown>
                  : {};
                setOrbState('thinking');
                const result = await executeTool(name, params);
                if (vapiRef.current !== vapiInstance) return;
                // Client tools cannot return a server tool-result frame to Vapi.
                // Inject the authenticated API result into conversation context
                // and explicitly trigger the model's next response.
                const contextMessage = result.success
                  ? `Verified app data for ${name}: ${JSON.stringify(result.data ?? result)}`
                  : `The app data request ${name} failed: ${result.error || 'No result was returned.'}. Do not guess or claim it succeeded.`;
                vapiInstance.send({
                  type: 'add-message',
                  message: { role: 'system', content: contextMessage },
                  triggerResponseEnabled: true,
                });
                addTranscript('system', result.success ? `Checked ${name}.` : result.error || `Could not complete ${name}.`, name);
                setOrbState('listening');
              } catch (toolError) {
                console.error('[voice] tool dispatch failed', {
                  tool: name || 'unknown',
                  errorName: toolError instanceof Error ? toolError.name : 'UnknownError',
                });
                if (vapiRef.current === vapiInstance) {
                  vapiInstance.send({
                    type: 'add-message',
                    message: { role: 'system', content: `The app data request ${name || 'tool'} failed. Do not guess or claim it succeeded; tell the user you could not verify it.` },
                    triggerResponseEnabled: true,
                  });
                  setOrbState('listening');
                }
              }
            }
          }
        });

        vapiInstance.on('error', (rawError: unknown) => {
          if (vapiRef.current !== vapiInstance) return;
          const event = rawError as { type?: unknown; stage?: unknown; error?: { name?: unknown; code?: unknown } | string };
          const error = event?.error;
          // Vapi also emits `error` for recoverable audio processor failures.
          // Ending the call for every such event breaks subsequent user turns.
          // Keep the call alive; startup failures and real room termination have
          // their own call-start-failed/call-end events.
          console.warn('[voice] recoverable SDK error', {
            type: typeof event?.type === 'string' ? event.type : 'unknown',
            stage: typeof event?.stage === 'string' ? event.stage : 'unknown',
            errorName: error && typeof error === 'object' && typeof error.name === 'string' ? error.name : 'unknown',
            errorCode: error && typeof error === 'object' && typeof error.code === 'string' ? error.code : undefined,
          });
        });

        const transcriber = {
          provider: 'deepgram',
          model: 'nova-3',
          language: 'en-IN',
        };
        const modelOverride = typeof vapiConfig.modelUrl === 'string' && vapiConfig.modelUrl
          ? {
              provider: 'custom-llm',
              url: vapiConfig.modelUrl,
              model: 'moms-magic-assistant',
              tools: CLIENT_VOICE_TOOLS,
            }
          : undefined;
        const assistantOverrides: Record<string, unknown> = {
          transcriber,
          clientMessages: ['transcript', 'tool-calls', 'function-call'],
          ...(modelOverride ? { model: modelOverride } : {}),
        };

        // Apply the same speech and app model configuration to the dashboard
        // assistant. Without an ID, a public HTTPS model endpoint is required;
        // Vapi cannot reach a developer's localhost URL.
        if (assistantId && assistantId.trim() !== '') {
          const call = await vapiInstance.start(assistantId, assistantOverrides);
          if (!call) throw new Error('Voice call startup failed.');
        } else {
          if (!modelOverride) throw new Error('Voice model endpoint is not publicly configured.');
          const call = await vapiInstance.start({
            transcriber,
            model: {
              ...modelOverride,
            },
            voice: {
              provider: 'playht',
              voiceId: 's3://voice-cloning-zero-shot/d9ff78ba-d016-47f6-b0ef-dd630f59414e/female-cs/manifest.json', // Emma
            },
            firstMessage: `Hello ${motherName}. I'm Mom’s Magic. How can I support you and your little ones today?`,
          });
          if (!call) throw new Error('Voice call startup failed.');
        }
      } else {
        throw new Error('Voice service is not configured.');
      }
    } catch (err: unknown) {
      if (attemptId !== startAttemptRef.current) return;
      voiceLifecycle.failStart();
      console.error('[voice] initialization failed', {
        errorName: err instanceof Error ? err.name : 'UnknownError',
      });
      const isNotAllowed = (err instanceof Error && err.name === 'NotAllowedError') || micPermissionDeniedRef.current;
      const isUnconfigured = err instanceof Error && err.message === 'Voice service is not configured.';
      const needsPublicUrl = err instanceof Error && err.message === 'Voice model endpoint is not publicly configured.';
      if (isNotAllowed) setHasMicPermission(false);
      const failedVapiInstance = vapiRef.current;
      vapiRef.current = null;
      if (failedVapiInstance) void failedVapiInstance.stop().catch(() => {});
      setIsVapiActive(false);
      setErrorMessage(
        isNotAllowed
          ? 'Microphone permission was denied. Please allow microphone access in your browser.'
          : needsPublicUrl
          ? 'Voice needs a public HTTPS app URL to connect its AI service. Please contact support.'
          : isUnconfigured
          ? 'Voice is not configured yet. Please contact support.'
          : 'Could not connect to voice service. Please check your network and try again.'
      );
      setOrbState('error');
    }
  };

  // Toggle mute
  const handleToggleMute = () => {
    if (vapiRef.current) {
      try {
        const nextMute = !vapiRef.current.isMuted();
        vapiRef.current.setMuted(nextMute);
        const actualMute = vapiRef.current.isMuted();
        setIsMuted(actualMute);
        addTranscript('system', actualMute ? 'Microphone muted.' : 'Microphone unmuted.');
      } catch (err) {
        console.warn('Mute toggle error:', err);
      }
    }
  };

  // Handle clicking a quick suggestion chip
  const handleSuggestionClick = async (text: string) => {
    addTranscript('user', text);
    setOrbState('thinking');

    try {
      const conversationMessages = [
        ...transcriptMessages
          .filter((message) => message.role === 'user' || message.role === 'assistant')
          .slice(-20)
          .map(({ role, content }) => ({ role, content })),
        { role: 'user', content: text },
      ];
      const profile = {
        motherName,
        postpartumDay: postpartumAge.day,
        postpartumStage: postpartumAge.stage,
        feedingMethod,
        dietaryRestrictions,
        motherComplications,
        children: children.map((child) => {
          const age = calculateBabyAge(child.birthDate);
          return {
            id: child.id,
            name: child.name,
            ageMonths: age.months,
            ageFormatted: age.formatted,
            complications: child.complications,
          };
        }),
      };

      // Voice quick prompts and dashboard chat share the same authenticated service.
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          profile,
          messages: conversationMessages,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Voice response service is unavailable.');
      if (!data.reply) throw new Error('The voice service returned no response. Please try again.');
      addTranscript('assistant', data.reply);

      setOrbState(isVapiActive ? 'listening' : 'idle');
    } catch (err) {
      console.error('Groq query error:', err);
      addTranscript('system', err instanceof Error ? err.message : "I couldn't complete that just now. Please try again.");
      setOrbState(isVapiActive ? 'listening' : 'idle');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner Card with Context */}
      <div className="rounded-3xl bg-white/60 border border-white/80 p-5 md:p-6 backdrop-blur-md shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#F3DCE1]/70 text-[#C9969A] text-[11px] font-bold uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5" />
            Groq Intelligence • Emma Voice • Multi-Child AI
          </div>
          <h2 className="text-xl md:text-2xl font-bold text-[#292628] font-serif">
            Maternal Voice Assistant
          </h2>
          <p className="text-xs md:text-sm text-[#827779]">
            Hands-free logging and intelligent guidance for {motherName} (Day {postpartumAge.day} Postpartum) & registered children.
          </p>
        </div>

        {/* Children Badges */}
        <div className="flex flex-wrap gap-2">
          {children.map((c) => {
            const age = calculateBabyAge(c.birthDate);
            return (
              <div
                key={c.id}
                className="flex items-center gap-2 rounded-2xl bg-white/90 border border-white px-3.5 py-2 shadow-xs"
              >
                <div className="w-7 h-7 rounded-xl bg-[#F3DCE1] text-[#C9969A] flex items-center justify-center font-bold text-xs">
                  <Baby className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-bold text-[#292628]">{c.name}</p>
                  <p className="text-[10px] text-[#827779]">{age.formatted}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Interactive Stage: Voice Orb & Primary Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-6">
        {/* Left Column: Voice Orb & Controls */}
        <div className="rounded-[32px] bg-gradient-to-b from-white/70 to-white/40 border border-white/80 p-6 md:p-8 backdrop-blur-md shadow-[0_12px_40px_rgba(140,110,120,0.06)] flex flex-col items-center justify-between min-h-[440px]">
          {/* Header Status Tag */}
          <div className="w-full flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  isVapiActive
                    ? isMuted
                      ? 'bg-amber-400'
                      : 'bg-emerald-500 animate-pulse'
                    : 'bg-stone-300'
                }`}
              />
              <span className="font-semibold text-[#4E4445]">
                {isVapiActive ? (isMuted ? 'Muted' : 'Live Voice Session') : 'Voice Inactive'}
              </span>
            </div>

            {hasMicPermission === false && (
              <span className="text-rose-600 font-medium text-[11px] flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5" /> Mic Access Required
              </span>
            )}
          </div>

          {/* Central Voice Orb */}
          <VoiceOrb
            state={orbState}
            volumeLevel={volumeLevel}
            statusMessage={errorMessage}
            onClick={isVapiActive ? handleToggleMute : handleStartConversation}
          />

          {/* Action Control Buttons */}
          <div className="w-full pt-4 flex flex-wrap items-center justify-center gap-3">
            {!isVapiActive ? (
              <button
                onClick={handleStartConversation}
                disabled={orbState === 'connecting'}
                className="inline-flex items-center gap-3 px-8 py-4 rounded-full bg-[#292628] text-white text-sm font-bold shadow-[0_8px_25px_rgba(41,38,40,0.25)] hover:bg-[#4E4445] active:scale-95 transition disabled:cursor-wait disabled:opacity-60"
              >
                <Mic className="w-5 h-5 text-[#EBC5D7]" />
                <span>{orbState === 'connecting' ? 'Connecting…' : 'Start Conversation'}</span>
              </button>
            ) : (
              <>
                <button
                  onClick={handleToggleMute}
                  className={`inline-flex items-center gap-2 px-5 py-3.5 rounded-full text-xs font-bold border transition ${
                    isMuted
                      ? 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
                      : 'bg-white/80 text-[#292628] border-white hover:bg-white shadow-xs'
                  }`}
                >
                  {isMuted ? <MicOff className="w-4 h-4 text-amber-700" /> : <Mic className="w-4 h-4 text-[#C9969A]" />}
                  <span>{isMuted ? 'Unmute Mic' : 'Mute Mic'}</span>
                </button>

                <button
                  onClick={handleEndConversation}
                  className="inline-flex items-center gap-2 px-6 py-3.5 rounded-full bg-rose-600/90 text-white text-xs font-bold shadow-md hover:bg-rose-700 active:scale-95 transition"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>End Conversation</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Right Column: Dynamic Transcript & Quick Voice Queries */}
        <div className="space-y-6 flex flex-col justify-between">
          {/* Live Transcript Box */}
          <VoiceTranscript
            messages={transcriptMessages}
            onClear={() => setTranscriptMessages([])}
          />

          {/* Quick Voice Exploration Suggestions */}
          <div className="rounded-3xl bg-white/50 border border-white/70 p-4 md:p-5 backdrop-blur-md shadow-xs">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#827779] mb-3">
              Try Speaking or Testing
            </p>
            <div className="grid grid-cols-2 gap-2">
              {VOICE_SUGGESTIONS.map((item, idx) => (
                <button
                  key={idx}
                  onClick={() => handleSuggestionClick(item.text)}
                  className="flex items-center justify-between p-2.5 rounded-2xl bg-white/70 border border-white text-left hover:bg-white hover:border-[#F3DCE1] hover:shadow-xs transition group text-xs"
                >
                  <span className="font-semibold text-[#292628] line-clamp-1">{item.label}</span>
                  <Sparkles className="w-3 h-3 text-[#C9969A] opacity-60 group-hover:opacity-100 shrink-0 ml-1.5" />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Guidance & Guardrails Info Box */}
      <div className="rounded-3xl bg-gradient-to-r from-[#FAF3F4] via-white/80 to-[#F5F8F5] border border-white/90 p-5 md:p-6 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-2xl bg-[#DDE9DF] text-emerald-800 flex items-center justify-center shrink-0 shadow-xs">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-[#292628]">Clinical Safety & Multi-Child Protection</h4>
            <p className="text-xs text-[#827779]">
              Mom’s Magic provides educational nutritional guidance according to WHO/UNICEF standards. Actions disambiguate between Ava and Mira before updating health records.
            </p>
          </div>
        </div>

        <button
          onClick={() => router.push('/dashboard')}
          className="text-xs font-bold text-[#C9969A] hover:text-[#292628] transition shrink-0"
        >
          View Dashboard →
        </button>
      </div>
    </div>
  );
}
