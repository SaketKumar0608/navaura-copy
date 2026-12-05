import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

type DetectedMealItemInput = {
  name?: string;
  confidence?: number;
  visible_portion?: 'small' | 'medium' | 'large' | 'unclear';
  nutrients?: {
    calories?: number;
    protein_g?: number;
    fat_g?: number;
    carbs_g?: number;
    fiber_g?: number;
    iron_mg?: number;
    calcium_mg?: number;
  };
};

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    try {
      const { data: meals, error } = await supabase
        .from('meals')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('[meals] Supabase fetch failed', {
          table: 'meals',
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
        });
        return NextResponse.json({ error: 'Saved meals could not be loaded.' }, { status: 503 });
      }

      return NextResponse.json({ success: true, data: meals || [] });
    } catch (err) {
      console.error('[meals] Unexpected fetch failure', err);
      return NextResponse.json({ error: 'Saved meals could not be loaded.' }, { status: 503 });
    }
  } catch (err) {
    console.error('Fetch meals error:', err);
    return NextResponse.json({ error: 'Failed to fetch saved meals' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { foodName, babyId, analysis, texture, preparation, allergenStatus, items, safetyNotes } = body;

    if (!foodName || !analysis) {
      return NextResponse.json({ error: 'Missing food name or analysis payload' }, { status: 400 });
    }

    if (babyId !== undefined && babyId !== null && (typeof babyId !== 'string' || !babyId.trim())) {
      return NextResponse.json({ error: 'Invalid child selection.' }, { status: 400 });
    }

    if (typeof babyId === 'string') {
      const { data: child, error: childError } = await supabase
        .from('babies')
        .select('id')
        .eq('id', babyId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (childError) {
        console.error('[meals] Supabase ownership query failed', { table: 'babies', code: childError.code, message: childError.message, details: childError.details, hint: childError.hint });
        return NextResponse.json({ error: 'The selected child could not be verified.' }, { status: 503 });
      }
      if (!child) return NextResponse.json({ error: 'That child does not belong to your account.' }, { status: 403 });
    }

    const mealRecord = {
      user_id: user.id,
      baby_id: typeof babyId === 'string' ? babyId : null,
      food_name: foodName,
      analysis,
      texture: texture || 'soft',
      preparation: preparation || 'cooked',
      allergen_status: allergenStatus || 'default',
      safety_notes: safetyNotes || {},
    };

    const { data: meal, error: mealError } = await supabase
      .from('meals')
      .insert(mealRecord)
      .select('*')
      .single();

    if (mealError || !meal) {
      if (mealError) console.error('[meals] Supabase insert failed', { table: 'meals', code: mealError.code, message: mealError.message, details: mealError.details, hint: mealError.hint });
      return NextResponse.json({ success: false, error: 'The meal could not be saved. Please try again.' }, { status: 503 });
    }

    let itemsSaved = true;
    if (Array.isArray(items) && items.length > 0) {
      const itemsToInsert = items.map((item: DetectedMealItemInput) => ({
        meal_id: meal.id,
        food_name: item.name || foodName,
        confidence: item.confidence || 0.9,
        visible_portion: item.visible_portion || 'medium',
        calories: item.nutrients?.calories || 0,
        protein_g: item.nutrients?.protein_g || 0,
        fat_g: item.nutrients?.fat_g || 0,
        carbs_g: item.nutrients?.carbs_g || 0,
        fiber_g: item.nutrients?.fiber_g || 0,
        iron_mg: item.nutrients?.iron_mg || 0,
        calcium_mg: item.nutrients?.calcium_mg || 0,
      }));
      const { error: itemsError } = await supabase.from('meal_items').insert(itemsToInsert);
      if (itemsError) {
        itemsSaved = false;
        console.error('[meals] Supabase insert failed', { table: 'meal_items', code: itemsError.code, message: itemsError.message, details: itemsError.details, hint: itemsError.hint });
      }
    }

    return NextResponse.json({ success: true, data: meal, itemsSaved });
  } catch (err) {
    console.error('Save meal error:', err);
    return NextResponse.json({ error: 'Failed to save meal' }, { status: 500 });
  }
}
