export type FoodType = 'veg' | 'nonveg';

export function foodTypeOf(values: string[]): FoodType | null {
  const tags = values.map((value) => value.trim().toLowerCase());
  if (tags.some((tag) => /non[-\s]?veg/.test(tag))) return 'nonveg';
  if (tags.some((tag) => /pure[-\s]?veg|vegetarian|^veg$/.test(tag))) return 'veg';
  return null;
}

export function chipFoodType(chip: string): FoodType | null {
  return foodTypeOf([chip]);
}

/** Indian veg / non-veg mark: green dot in a square, brown triangle in a square. */
export function FoodMark({ type, label: labelOverride }: { type: FoodType; label?: string }) {
  const label = labelOverride ?? (type === 'veg' ? 'Pure veg' : 'Non-veg');
  return (
    <span className={`food-mark ${type}`} role="img" aria-label={label} title={label}>
      <i aria-hidden="true" />
    </span>
  );
}
