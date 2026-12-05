import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { calculateBabyAge, calculatePostpartumAge } from '@/lib/age';
import { calculateChildStage } from '@/lib/children';
import { generatePersonalizedInsights } from '@/lib/personalization';
import { getLocalDayBounds, normalizeTimeZone } from '@/lib/local-day';
import { getChildDailySummary, getChildFoodLogs, getHydrationLogs, getLastFeeding } from '@/lib/assistant-tools';

export const runtime = 'nodejs';

interface DemoChild {
  id: string;
  name: string;
  birthDate: string;
  birth_date?: string;
  weightKg?: number;
  birth_weight_kg?: number;
  feedingMethod?: string;
  feeding_method?: string;
  complications?: string;
}

interface DemoFeedingLog {
  id?: string;
  child_id?: string;
  childId?: string;
  baby_id?: string;
  feeding_type?: string;
  amount_ml?: number;
  duration_minutes?: number;
  food_name?: string;
  notes?: string;
  logged_at?: string;
  loggedAt?: string;
}

interface DemoHydrationLog {
  amount_ml?: number;
  beverage_type?: string;
  logged_at?: string;
}

interface DemoWellnessLog {
  energy_rating?: number;
  rest_rating?: number;
  mood_rating?: number;
  notes?: string;
  logged_at?: string;
}

interface DemoProfile {
  motherName?: string;
  postpartumDate?: string;
  feedingMethod?: string;
  dietaryRestrictions?: string;
  motherComplications?: string;
}

export type VoiceToolPayload = {
  toolName: string;
  parameters: Record<string, unknown>;
  clientContext?: {
    isDemo?: boolean;
    demoChildren?: DemoChild[];
    demoFeedingLogs?: DemoFeedingLog[];
    demoHydrationLogs?: DemoHydrationLog[];
    demoWellnessLogs?: DemoWellnessLog[];
    demoMeals?: unknown[];
    demoProfile?: DemoProfile;
    timeZone?: string;
  };
};

export async function POST(request: Request) {
  const requestId = crypto.randomUUID();
  let requestedTool = 'unknown';
  try {
    const body: VoiceToolPayload = await request.json();
    const { toolName, parameters = {}, clientContext } = body;
    requestedTool = typeof toolName === 'string' ? toolName : 'unknown';

    if (!toolName) {
      return NextResponse.json({ success: false, error: 'toolName is required' }, { status: 400 });
    }

    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (!user) {
      console.warn('[voice-tools] Authentication required', { requestId, toolName: requestedTool, authCode: authError?.code || undefined });
      return NextResponse.json({ success: false, error: 'Sign in to use saved health information.', requestId }, { status: 401 });
    }

    // Health records are always read from the authenticated account; browser
    // supplied demo arrays are never accepted as records or write confirmations.
    const isDemo = false;
    const timeZone = normalizeTimeZone(clientContext?.timeZone);
    const todayBounds = getLocalDayBounds(new Date(), timeZone);

    // Helper to resolve child from Supabase or Demo
    async function resolveChild(identifier?: string): Promise<DemoChild | null> {
      if (isDemo) {
        const demoChildren = (clientContext?.demoChildren || []) as DemoChild[];
        if (!identifier) {
          return demoChildren.length === 1 ? demoChildren[0] : null;
        }
        const lower = identifier.toLowerCase().trim();
        return demoChildren.find(
          (c) => c.id === identifier || c.name.toLowerCase() === lower
        ) || null;
      }

      if (!user) return null;
      const { data: babies, error } = await supabase
        .from('babies')
        .select('*')
        .eq('user_id', user.id);

      if (error) {
        console.error('[voice-tools] Supabase query failed', { requestId, operation: 'resolve_child', table: 'babies', code: error.code, message: error.message });
        throw new Error('Unable to retrieve child profiles.');
      }
      if (!babies || babies.length === 0) return null;
      const typedBabies: DemoChild[] = babies.map((b) => ({
        id: b.id,
        name: b.name,
        birthDate: b.birth_date,
        birth_weight_kg: b.birth_weight_kg ? Number(b.birth_weight_kg) : undefined,
        complications: b.complications || 'None',
      }));

      if (!identifier) {
        return typedBabies.length === 1 ? typedBabies[0] : null;
      }
      const lower = identifier.toLowerCase().trim();
      return typedBabies.find(
        (b) => b.id === identifier || b.name.toLowerCase() === lower
      ) || null;
    }

    switch (toolName) {
      case 'getChildFoodLogs':
      case 'getHydrationLogs':
      case 'getChildDailySummary':
      case 'getLastFeeding': {
        if (!user) return NextResponse.json({ success: false, error: 'Sign in to retrieve saved health records.' }, { status: 401 });
        const childId = typeof parameters.childId === 'string' ? parameters.childId : '';
        const options = { date: parameters.date, timeZone };
        let data: unknown;
        if (toolName === 'getChildFoodLogs') data = await getChildFoodLogs({ supabase, user, requestId }, childId, options);
        else if (toolName === 'getHydrationLogs') data = await getHydrationLogs({ supabase, user, requestId }, options);
        else if (toolName === 'getChildDailySummary') data = await getChildDailySummary({ supabase, user, requestId }, childId, options);
        else data = await getLastFeeding({ supabase, user, requestId }, childId);
        return NextResponse.json({ success: true, data });
      }

      case 'get_mother_profile': {
        if (isDemo) {
          const profile = clientContext?.demoProfile;
          if (!profile) return NextResponse.json({ success: false, error: 'No profile data is available in this demo session.' }, { status: 404 });
          const age = profile.postpartumDate ? calculatePostpartumAge(profile.postpartumDate) : null;
          return NextResponse.json({
            success: true,
            data: {
              name: profile.motherName || 'Mama',
              postpartumDay: age?.day ?? null,
              postpartumStage: age?.stage ?? null,
              feedingMethod: profile.feedingMethod || null,
              dietaryRestrictions: profile.dietaryRestrictions || null,
              complications: profile.motherComplications || null,
            },
          });
        }

        if (!user) {
          return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const { data: profile, error } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', user.id)
          .maybeSingle();

        if (error) {
          console.error('[voice-tools] Supabase query failed', { requestId, operation: 'get_mother_profile', table: 'profiles', code: error.code, message: error.message });
          return NextResponse.json({ success: false, error: 'Unable to retrieve your profile.', requestId }, { status: 503 });
        }

        const age = profile?.postpartum_date ? calculatePostpartumAge(profile.postpartum_date) : null;

        return NextResponse.json({
          success: true,
          data: {
            name: profile?.mother_name || 'Mama',
            postpartumDay: age?.day ?? null,
            postpartumStage: age?.stage ?? null,
            feedingMethod: profile?.feeding_method || null,
            dietaryRestrictions: profile?.dietary_restrictions || null,
            complications: profile?.allergen_awareness || null,
          },
        });
      }

      case 'get_children': {
        if (isDemo) {
          const demoChildren = (clientContext?.demoChildren || []) as DemoChild[];
          return NextResponse.json({
            success: true,
            data: demoChildren.map((c) => {
              const age = calculateBabyAge(c.birthDate || c.birth_date || '');
              return {
                id: c.id,
                name: c.name,
                birthDate: c.birthDate || c.birth_date,
                ageFormatted: age.formatted,
                ageMonths: age.months,
                feedingMethod: c.feedingMethod || c.feeding_method || 'solids',
                developmentalStage: calculateChildStage(age.months),
                complications: c.complications || 'None',
              };
            }),
          });
        }

        if (!user) {
          return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const { data: babies, error } = await supabase
          .from('babies')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: true });

        if (error) {
          console.error('[voice-tools] Supabase query failed', { requestId, operation: 'get_children', table: 'babies', code: error.code, message: error.message });
          return NextResponse.json({ success: false, error: 'Saved child profiles are temporarily unavailable.', requestId }, { status: 503 });
        }

        const formatted = (babies || []).map((b: { id: string; name: string; birth_date: string; birth_weight_kg?: number | null; complications?: string | null }) => {
          const age = calculateBabyAge(b.birth_date);
          return {
            id: b.id,
            name: b.name,
            birthDate: b.birth_date,
            ageFormatted: age.formatted,
            ageMonths: age.months,
            developmentalStage: calculateChildStage(age.months),
            weightKg: b.birth_weight_kg ? Number(b.birth_weight_kg) : undefined,
            complications: b.complications || 'None',
          };
        });

        return NextResponse.json({ success: true, data: formatted });
      }

      case 'get_child_profile': {
        const child_name = typeof parameters.child_name === 'string' ? parameters.child_name : undefined;
        const child_id = typeof parameters.child_id === 'string' ? parameters.child_id : undefined;
        const target = await resolveChild(child_id || child_name);

        if (!target) {
          return NextResponse.json({
            success: false,
            error: 'Child not found. Please specify which child by name (e.g. Ava or Mira).',
          });
        }

        const birthDate = target.birth_date || target.birthDate || '';
        const age = calculateBabyAge(birthDate);

        return NextResponse.json({
          success: true,
          data: {
            id: target.id,
            name: target.name,
            birthDate,
            ageFormatted: age.formatted,
            ageMonths: age.months,
            stage: calculateChildStage(age.months),
            feedingMethod: target.feeding_method || target.feedingMethod || 'solids',
            complications: target.complications || 'None',
          weightKg: target.birth_weight_kg || target.weightKg || null,
          },
        });
      }

      case 'get_feeding_history': {
        const child_name = typeof parameters.child_name === 'string' ? parameters.child_name : undefined;
        const child_id = typeof parameters.child_id === 'string' ? parameters.child_id : undefined;
        const limit = typeof parameters.limit === 'number' ? parameters.limit : 10;
        const targetChild = await resolveChild(child_id || child_name);

        if (!targetChild) {
          return NextResponse.json({
            success: false,
            error: child_name || child_id
              ? 'That child profile could not be found in your account.'
              : 'Please specify which child you want to check.',
          }, { status: 404 });
        }

        if (isDemo) {
          const logs = (clientContext?.demoFeedingLogs || []).filter((l) => l.child_id === targetChild.id || l.childId === targetChild.id);
          return NextResponse.json({
            success: true,
            childName: targetChild?.name || 'All children',
            data: logs.slice(0, Number(limit)),
          });
        }

        if (!user) {
          return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        let query = supabase
          .from('feeding_logs')
          .select('*')
          .eq('user_id', user.id)
          .order('logged_at', { ascending: false })
          .limit(Number(limit));

        if (targetChild) {
          query = query.eq('baby_id', targetChild.id);
        }

        const { data: logs, error } = await query;
        if (error) {
          console.error('[voice-tools] Supabase query failed', { requestId, operation: 'get_feeding_history', table: 'feeding_logs', code: error.code, message: error.message });
          return NextResponse.json({ success: false, error: 'Saved feeding records are temporarily unavailable.', requestId }, { status: 503 });
        }

        return NextResponse.json({
          success: true,
          childName: targetChild?.name || 'All children',
          data: logs || [],
        });
      }

      case 'get_todays_feeding_summary': {
        const child_name = typeof parameters.child_name === 'string' ? parameters.child_name : undefined;
        const child_id = typeof parameters.child_id === 'string' ? parameters.child_id : undefined;
        const targetChild = await resolveChild(child_id || child_name);
        if (!targetChild) {
          return NextResponse.json({
            success: false,
            error: child_name || child_id ? 'That child profile could not be found in your account.' : 'Please specify which child you want to check.',
          }, { status: 404 });
        }
        if (isDemo) {
          const allLogs = clientContext?.demoFeedingLogs || [];
          const targetLogs = allLogs.filter((l) => l.child_id === targetChild.id || l.childId === targetChild.id);

          const todaysLogs = targetLogs.filter((l) => {
            const loggedAt = l.logged_at || l.loggedAt;
            return Boolean(loggedAt && loggedAt >= todayBounds.start && loggedAt < todayBounds.end);
          });
          return NextResponse.json({
            success: true,
            childName: targetChild?.name || 'All children',
            totalFeeds: todaysLogs.length,
            feeds: todaysLogs,
          });
        }

        if (!user) {
          return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const records = await getChildFoodLogs({ supabase, user, requestId }, targetChild.id, { timeZone });

        return NextResponse.json({
          success: true,
          childName: targetChild.name,
          totalFeeds: records.feedingLogs.length,
          feeds: records.feedingLogs,
          foodRecords: {
            scannedMeals: records.scannedMeals,
            foodIntroductions: records.foodIntroductions,
          },
          sourceStatus: records.sourceStatus,
          complete: records.complete,
          empty: records.empty,
        });
      }

      case 'log_feeding': {
        const child_name = typeof parameters.child_name === 'string' ? parameters.child_name : undefined;
        const child_id = typeof parameters.child_id === 'string' ? parameters.child_id : undefined;
        const feeding_type = typeof parameters.feeding_type === 'string' ? parameters.feeding_type : undefined;
        const amount_ml = typeof parameters.amount_ml === 'number' ? parameters.amount_ml : undefined;
        const duration_minutes = typeof parameters.duration_minutes === 'number' ? parameters.duration_minutes : undefined;
        const food_name = typeof parameters.food_name === 'string' ? parameters.food_name : undefined;
        const notes = typeof parameters.notes === 'string' ? parameters.notes : '';

        if (!feeding_type) {
          return NextResponse.json({ success: false, error: 'Feeding type is required (breastfeeding, expressed, formula, solids).' }, { status: 400 });
        }

        const targetChild = await resolveChild(child_id || child_name);
        if (!targetChild) {
          return NextResponse.json({
            success: false,
            error: 'Child not specified or ambiguous. Please tell me which child this is for (e.g. Ava or Mira).',
          });
        }

        const newLog = {
          id: crypto.randomUUID(),
          baby_id: targetChild.id,
          child_id: targetChild.id,
          feeding_type,
          amount_ml: amount_ml ? Number(amount_ml) : null,
          duration_minutes: duration_minutes ? Number(duration_minutes) : null,
          food_name: food_name || null,
          notes: notes || '',
          logged_at: new Date().toISOString(),
        };

        if (isDemo) {
          return NextResponse.json({
            success: true,
            demo: true,
            message: `Logged ${feeding_type}${amount_ml ? ` (${amount_ml} ml)` : ''}${food_name ? ` of ${food_name}` : ''} for ${targetChild.name}.`,
            data: newLog,
            childName: targetChild.name,
          });
        }

        if (!user) {
          return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const { data: saved, error } = await supabase
          .from('feeding_logs')
          .insert({
            id: newLog.id,
            user_id: user.id,
            baby_id: targetChild.id,
            feeding_type: newLog.feeding_type,
            amount_ml: newLog.amount_ml,
            duration_minutes: newLog.duration_minutes,
            food_name: newLog.food_name,
            notes: newLog.notes,
            logged_at: newLog.logged_at,
          })
          .select('*')
          .single();

        if (error) {
          console.error('[voice-tools] Supabase insert failed', { requestId, operation: 'log_feeding', table: 'feeding_logs', code: error.code, message: error.message });
          return NextResponse.json({ success: false, error: 'The feeding record could not be saved. Please try again.', requestId }, { status: 503 });
        }

        return NextResponse.json({
          success: true,
          message: `Logged ${feeding_type} for ${targetChild.name}.`,
          data: saved,
          childName: targetChild.name,
        });
      }

      case 'get_hydration': {
        if (isDemo) {
          const logs = (clientContext?.demoHydrationLogs || []).filter((l) => {
            return Boolean(l.logged_at && l.logged_at >= todayBounds.start && l.logged_at < todayBounds.end);
          });
          const todayTotal = logs.reduce((sum: number, l) => sum + (Number(l.amount_ml) || 0), 0);
          return NextResponse.json({
            success: true,
            data: {
              todayTotalMl: todayTotal,
              goalMl: 2500,
              percentOfGoal: Math.min(100, Math.round((todayTotal / 2500) * 100)),
              recentLogs: logs.slice(0, 5),
            },
          });
        }

        if (!user) {
          return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const hydration = await getHydrationLogs({ supabase, user, requestId }, { timeZone });
        const logs = hydration.logs;
        const todayTotal = hydration.totalMl;

        return NextResponse.json({
          success: true,
          data: {
            todayTotalMl: todayTotal,
            goalMl: 2500,
            percentOfGoal: Math.min(100, Math.round((todayTotal / 2500) * 100)),
            recentLogs: logs.slice(0, 5),
          },
        });
      }

      case 'log_hydration': {
        const amount_ml = typeof parameters.amount_ml === 'number' ? parameters.amount_ml : Number(parameters.amount_ml);
        const beverage_type = typeof parameters.beverage_type === 'string' ? parameters.beverage_type : 'water';

        if (!Number.isFinite(amount_ml) || amount_ml <= 0) {
          return NextResponse.json({ success: false, error: 'Please specify a valid water amount in ml.' }, { status: 400 });
        }

        const newLog = {
          id: crypto.randomUUID(),
          amount_ml,
          beverage_type,
          logged_at: new Date().toISOString(),
        };

        if (isDemo) {
          return NextResponse.json({
            success: true,
            demo: true,
            message: `Logged ${amount_ml} ml of ${beverage_type}.`,
            data: newLog,
          });
        }

        if (!user) {
          return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const { data: saved, error } = await supabase
          .from('hydration_logs')
          .insert({
            id: newLog.id,
            user_id: user.id,
            amount_ml: newLog.amount_ml,
            beverage_type: newLog.beverage_type,
            logged_at: newLog.logged_at,
          })
          .select('*')
          .single();

        if (error) {
          console.error('[voice-tools] Supabase insert failed', { requestId, operation: 'log_hydration', table: 'hydration_logs', code: error.code, message: error.message });
          return NextResponse.json({
            success: false,
            error: 'The hydration record could not be saved. Please try again.',
            requestId,
          }, { status: 503 });
        }

        return NextResponse.json({
          success: true,
          message: `Logged ${amount_ml} ml of ${beverage_type}.`,
          data: saved,
        });
      }

      case 'get_recent_meals':
      case 'get_meal_analysis': {
        if (isDemo) {
          return NextResponse.json({ success: true, data: (clientContext?.demoMeals || []).slice(0, 5) });
        }

        if (!user) {
          return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const { data: meals, error } = await supabase
          .from('meals')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(5);

        if (error) {
          return NextResponse.json({ success: false, error: error.message }, { status: 500 });
        }

        return NextResponse.json({ success: true, data: meals || [] });
      }

      case 'get_wellness_summary': {
        if (isDemo) {
          const latestLog = clientContext?.demoWellnessLogs?.[0];
          if (!latestLog) return NextResponse.json({ success: true, data: null });
          return NextResponse.json({ success: true, data: latestLog });
        }

        if (!user) {
          return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const { data: wellness } = await supabase
          .from('wellness_logs')
          .select('*')
          .eq('user_id', user.id)
          .order('logged_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        return NextResponse.json({
          success: true,
          data: wellness || null,
        });
      }

      case 'get_recommendations': {
        const child_name = typeof parameters.child_name === 'string' ? parameters.child_name : undefined;
        const child_id = typeof parameters.child_id === 'string' ? parameters.child_id : undefined;
        const targetChild = await resolveChild(child_id || child_name);
        if (!targetChild) return NextResponse.json({ success: false, error: 'Specify a registered child so I can use the correct profile.' }, { status: 404 });

        let profile = null;
        if (isDemo) profile = clientContext?.demoProfile || null;
        else if (user) {
          const { data, error } = await supabase.from('profiles').select('mother_name, postpartum_date, allergen_awareness').eq('id', user.id).maybeSingle();
          if (error) return NextResponse.json({ success: false, error: 'Unable to retrieve your profile.' }, { status: 500 });
          profile = data;
        }
        const birthDate = targetChild.birth_date || targetChild.birthDate;
        const postDate = profile && 'postpartum_date' in profile ? profile.postpartum_date : profile?.postpartumDate;
        const childFeedingMethod = targetChild.feeding_method || targetChild.feedingMethod;
        if (!birthDate || !postDate || !childFeedingMethod) {
          return NextResponse.json({ success: false, error: 'Profile dates or feeding details are incomplete, so personalized recommendations are unavailable.' }, { status: 422 });
        }

        const insights = generatePersonalizedInsights({
          motherName: profile && 'mother_name' in profile ? profile.mother_name || 'Mama' : profile?.motherName || 'Mama',
          postpartumStage: calculatePostpartumAge(postDate),
          babyName: targetChild.name,
          babyAge: calculateBabyAge(birthDate),
          feedingMethod: childFeedingMethod,
          motherComplications: profile && 'allergen_awareness' in profile ? profile.allergen_awareness || 'Not provided' : profile?.motherComplications || 'Not provided',
          babyComplications: targetChild?.complications || 'None',
        });

        return NextResponse.json({
          success: true,
          childName: targetChild?.name || 'All',
          data: insights,
        });
      }

      default:
        return NextResponse.json({ success: false, error: `Unknown tool: ${toolName}` }, { status: 400 });
    }
  } catch (err) {
    console.error('[voice-tools] Tool execution failed', {
      requestId,
      toolName: requestedTool,
      errorName: err instanceof Error ? err.name : 'UnknownError',
    });
    return NextResponse.json({ success: false, error: 'The requested health action could not be completed.', requestId }, { status: 500 });
  }
}
