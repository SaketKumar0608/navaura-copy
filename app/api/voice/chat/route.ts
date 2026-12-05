import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

const VOICE_TOOLS_SCHEMA = [
  {
    type: 'function',
    function: {
      name: 'get_children',
      description: 'Get the list of all registered children with their names, ages, and developmental stages.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_feeding_history',
      description: 'Retrieve logged feeding history for a specific child.',
      parameters: {
        type: 'object',
        properties: {
          child_name: {
            type: 'string',
            description: 'Name of the child (e.g., Ava or Mira).',
          },
          limit: {
            type: 'number',
            description: 'Number of recent records to retrieve (default 5).',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_todays_feeding_summary',
      description: "Get today's total feedings and summary for a child.",
      parameters: {
        type: 'object',
        properties: {
          child_name: {
            type: 'string',
            description: 'Name of the child (e.g., Ava or Mira).',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'log_feeding',
      description: 'Log a new feeding session for a specific child into the health database.',
      parameters: {
        type: 'object',
        properties: {
          child_name: {
            type: 'string',
            description: 'Name of the child (e.g., Ava or Mira).',
          },
          feeding_type: {
            type: 'string',
            enum: ['breastfeeding', 'expressed', 'formula', 'solids'],
            description: 'Type of feeding.',
          },
          amount_ml: {
            type: 'number',
            description: 'Volume in milliliters if applicable.',
          },
          duration_minutes: {
            type: 'number',
            description: 'Nursing duration in minutes if applicable.',
          },
          food_name: {
            type: 'string',
            description: 'Name of solid food or puree if solids.',
          },
          notes: {
            type: 'string',
            description: 'Observations, reactions, or notes.',
          },
        },
        required: ['child_name', 'feeding_type'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_hydration',
      description: "Get the mother's daily water intake status and hydration goal.",
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'log_hydration',
      description: "Log water or beverage consumption in milliliters for the mother's hydration tracker.",
      parameters: {
        type: 'object',
        properties: {
          amount_ml: {
            type: 'number',
            description: 'Amount in milliliters (e.g. 250, 400, 500).',
          },
          beverage_type: {
            type: 'string',
            description: 'Type of beverage (water, herbal tea, electrolyte). Defaults to water.',
          },
        },
        required: ['amount_ml'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_recent_meals',
      description: "Retrieve recent meal scanner analyses and nutrient breakdowns for the mother's plate.",
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'navigate_to_section',
      description: 'Navigate the application UI to a specific screen or section upon user request.',
      parameters: {
        type: 'object',
        properties: {
          section: {
            type: 'string',
            enum: ['dashboard', 'scanner', 'journey', 'feeding', 'wellness', 'hydration', 'nutrition', 'history', 'profile', 'settings'],
            description: 'Target section route to open.',
          },
          target_child: {
            type: 'string',
            description: 'Optional name of child if navigating to child-specific view like journey or feeding.',
          },
        },
        required: ['section'],
      },
    },
  },
];

type ChildItem = {
  name: string;
  ageFormatted?: string;
  ageMonths?: number;
  developmentalStage?: string;
  feedingMethod?: string;
  complications?: string;
};

export async function POST(request: Request) {
  const requestId = crypto.randomUUID();
  try {
    const body = await request.json();
    const {
      messages = [],
      motherContext,
      childrenContext = [],
      stream = false,
    } = body as {
      messages?: unknown[];
      stream?: boolean;
      motherContext?: {
        name?: string;
        postpartumDay?: number;
        postpartumStage?: string;
        feedingMethod?: string;
        dietaryRestrictions?: string;
        complications?: string;
        todayWaterMl?: number;
      };
      childrenContext?: ChildItem[];
    };

    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'Groq API key not configured' }, { status: 500 });
    }

    const motherName = motherContext?.name || 'Mama';
    const postpartumDay = motherContext?.postpartumDay;
    const postpartumStage = motherContext?.postpartumStage;
    const feedingMethod = motherContext?.feedingMethod;
    const dietary = motherContext?.dietaryRestrictions;
    const motherComplications = motherContext?.complications;

    const childrenSummary = childrenContext.length > 0
      ? childrenContext.map((c, i) => {
          return `- Child ${i + 1}: ${c.name}, ${c.ageFormatted || ''} (${c.ageMonths ?? 0}m), Stage: ${c.developmentalStage || 'Standard'}, Feeding: ${c.feedingMethod || 'solids'}${c.complications && c.complications !== 'None' ? `, Medical note: ${c.complications}` : ''}`;
        }).join('\n')
      : '- No child profiles were provided.';

    const systemPrompt = `You are Mom’s Magic Voice AI, a calm, warm, human, supportive, and concise maternal & infant nutrition companion powered by Groq.
You are speaking directly with ${motherName} via real-time voice.
You are an educational and communication assistant, not a medical professional. Never diagnose, prescribe, or recommend medication doses. For potentially serious symptoms, recommend immediate professional assessment or emergency services.
Never invent meals, feedings, hydration totals, profiles, or timestamps. For activity questions, use available data tools. If a tool is absent or fails, say you cannot verify the record instead of guessing. Answer the latest user question directly; use prior turns only for context.

MOTHER PROFILE (context supplied by the signed-in app; it may be incomplete):
- Name: ${motherName}
- Postpartum Stage: ${postpartumDay == null ? 'not provided' : `Day ${postpartumDay}`} (${postpartumStage || 'not provided'})
- Feeding Method: ${feedingMethod || 'not provided'}
- Dietary Notes: ${dietary || 'not provided'}
- Medical Complications: ${motherComplications || 'not provided'}
- Do not claim a hydration total or other logged activity unless a data tool returns it.

REGISTERED CHILDREN:
${childrenSummary}

CRITICAL MULTI-CHILD & CONVERSATION RULES:
1. Multi-Child Disambiguation:
   - When the user asks about or wants to log an action for "the baby" and multiple children exist, ask gently which child she means (e.g. "Should I check that for Ava or Mira?").
   - Never confuse Ava's records with Mira's records.
   - When a specific child is named (e.g. "Ava"), operate strictly on that child.
2. Tool Usage:
   - Use functions (tools) to retrieve real user data for logged activity. Never infer logs from the profile, prompt, or memory.
   - Use 'navigate_to_section' when the user asks to see or open a screen (e.g. "Show me baby journey", "Take me to meal scanner", "Open hydration").
3. Voice-Friendly Tone:
   - Speak naturally and warmly. Keep responses concise (1 to 3 short sentences) because this is a spoken conversation.
   - Do NOT use markdown asterisks (*, **), bullet lists, or robotic greetings.
   - For database writes (e.g. log_feeding), confirm once completed: "Done. I've logged 120 ml of formula for Ava."
4. Clinical Safety:
   - Provide educational nutrition guidance grounded in WHO/UNICEF/AAP guidelines.
   - Never diagnose, prescribe medications, or replace a healthcare provider. For concerning symptoms, kindly advise consulting a pediatrician or obstetrician.`;

    const MODELS = [
      process.env.GROQ_VOICE_MODEL || 'openai/gpt-oss-120b',
      'qwen/qwen3.8-27b',
      'openai/gpt-oss-20b',
    ].filter((model, index, models) => models.indexOf(model) === index);

    const normalizedMessages = messages.filter((message): message is Record<string, unknown> => {
      if (!message || typeof message !== 'object') return false;
      const item = message as Record<string, unknown>;
      return ['user', 'assistant', 'tool', 'function'].includes(String(item.role))
        && (typeof item.content === 'string' || Array.isArray(item.content) || item.tool_calls !== undefined || item.tool_call_id !== undefined);
    });
    if (!normalizedMessages.some((message) => message.role === 'user')) {
      return NextResponse.json({ error: 'No user message was received. Please try speaking again.' }, { status: 400 });
    }

    for (const model of MODELS) {
      try {
        const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              ...normalizedMessages,
            ],
            tools: Array.isArray(body.tools) ? body.tools : VOICE_TOOLS_SCHEMA,
            tool_choice: body.tool_choice || 'auto',
            temperature: 0.5,
            max_tokens: 500,
            stream: stream === true,
          }),
          signal: AbortSignal.timeout(20_000),
        });

        if (!response.ok) {
          if (response.status === 429) {
            await new Promise((r) => setTimeout(r, 600));
            continue;
          }
          console.warn('[voice-chat] provider rejected request', { requestId, model, status: response.status });
          continue;
        }

        if (stream === true) {
          console.info('[voice-chat] streaming response started', { requestId, model });
          return new Response(response.body, {
            status: response.status,
            headers: {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache, no-transform',
              Connection: 'keep-alive',
              'X-Request-Id': requestId,
            },
          });
        }

        const data = await response.json();
        const choice = data?.choices?.[0];

        if (!choice?.message) {
          console.warn('[voice-chat] provider returned an empty completion', { requestId, model });
          continue;
        }

        console.info('[voice-chat] response completed', { requestId, model });
        return NextResponse.json({
          id: data.id || crypto.randomUUID(),
          object: 'chat.completion',
          created: data.created || Math.floor(Date.now() / 1000),
          model: data.model || model,
          choices: [{ index: 0, message: choice.message, finish_reason: choice.finish_reason || 'stop' }],
        }, { headers: { 'X-Request-Id': requestId } });
      } catch (err) {
        console.warn('[voice-chat] provider request failed', {
          requestId,
          model,
          errorName: err instanceof Error ? err.name : 'UnknownError',
        });
      }
    }

    console.error('[voice-chat] all configured providers failed', { requestId, providerCount: MODELS.length });
    return NextResponse.json({ error: 'Mom’s Magic could not reach the voice response service. Please try again.', requestId }, { status: 503 });
  } catch (err) {
    console.error('[voice-chat] request failed', { requestId, errorName: err instanceof Error ? err.name : 'UnknownError' });
    return NextResponse.json({ error: 'Failed to process voice conversation', requestId }, { status: 500 });
  }
}
