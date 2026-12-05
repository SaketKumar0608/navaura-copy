import { z } from 'zod';

export const recognizedFoodSchema = z.object({
  foods: z.array(
    z.object({
      name: z.string().min(1),
      confidence: z.number().min(0).max(1),
      visible_portion: z.enum(['small', 'medium', 'large', 'unclear']).default('medium'),
    }),
  ),
  meal_description: z.string().min(1),
  uncertainty: z.string().optional().default(''),
});

export type RecognizedFood = z.infer<typeof recognizedFoodSchema>;

// qwen3.8-27b is the active Groq model in this project that accepts image input.
// Keep it after an optional override so stale model IDs fail over to a real vision model.
const VISION_MODELS = [...new Set([
  process.env.GROQ_VISION_MODEL?.trim(),
  'qwen/qwen3.8-27b',
].filter((model): model is string => Boolean(model)))];

export async function callGroqVision(image: File): Promise<RecognizedFood> {
  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey) {
    throw new Error('GROQ_API_KEY is missing from environment configuration');
  }

  const arrayBuffer = await image.arrayBuffer();
  const base64 = Buffer.from(arrayBuffer).toString('base64');
  const mimeType = image.type || 'image/jpeg';

  const promptText = `You are the food-perception engine of Mom’s Magic.
Analyze the provided meal image and return ONLY a valid JSON object matching this exact schema:
{
  "foods": [
    {
      "name": "string",
      "confidence": 0.95,
      "visible_portion": "small" | "medium" | "large" | "unclear"
    }
  ],
  "meal_description": "string describing the dish",
  "uncertainty": "string note if food item lighting or identity is ambiguous, or empty"
}

Important Instructions:
- Identify visible food items.
- Provide a confidence score between 0.0 and 1.0 for each item.
- Do NOT provide medical advice or nutrient numbers.
- Return ONLY valid JSON, with no markdown code blocks or surrounding text.`;

  let _lastError: Error | null = null;

  for (const model of VISION_MODELS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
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
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: promptText,
                  },
                  {
                    type: 'image_url',
                    image_url: {
                      url: `data:${mimeType};base64,${base64}`,
                    },
                  },
                ],
              },
            ],
            temperature: 0.2,
            max_tokens: 1200,
          }),
        });

        if (!response.ok) {
          const errorText = await response.text();
          // If rate limited, wait briefly or try next model
          if (response.status === 429) {
            console.warn(`Groq model ${model} rate limited (429), trying next fallback...`);
            await new Promise((res) => setTimeout(res, 1200));
            break; // Move to next model
          }
          throw new Error(`Groq provider HTTP ${response.status}: ${errorText}`);
        }

        const data = await response.json();
        let rawContent = data?.choices?.[0]?.message?.content;

        if (typeof rawContent !== 'string') {
          throw new Error('Groq response choice contained invalid content string');
        }

        // Clean markdown code fence formatting if present
        rawContent = rawContent.trim();
        if (rawContent.startsWith('```json')) {
          rawContent = rawContent.replace(/^```json\s*/, '').replace(/\s*```$/, '');
        } else if (rawContent.startsWith('```')) {
          rawContent = rawContent.replace(/^```\s*/, '').replace(/\s*```$/, '');
        }

        const parsed = JSON.parse(rawContent);
        return recognizedFoodSchema.parse(parsed);
      } catch (err) {
        _lastError = err instanceof Error ? err : new Error(String(err));
        await new Promise((res) => setTimeout(res, 800));
      }
    }
  }

  console.error('Groq Vision failed for all configured models:', _lastError?.message || 'No valid model response received.');
  throw new Error('Food recognition is unavailable. No foods were guessed from the image.');
}
