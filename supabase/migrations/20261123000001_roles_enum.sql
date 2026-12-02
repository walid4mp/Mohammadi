-- 20261123000001: توسيع أدوار النظام (يجب أن تكون في معاملة منفصلة قبل استخدام القيم الجديدة)
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'moderator';
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'finance';
