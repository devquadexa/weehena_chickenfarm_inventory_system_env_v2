/**
 * Converts weight value to kilograms based on the unit
 * @param value - The numeric weight value
 * @param unit - The unit of measurement ('g' or 'kg')
 * @returns Weight in kilograms
 */
export const convertToKg = (value: number, unit: 'g' | 'kg'): number => {
  if (unit === 'g') {
    return value / 1000;
  }
  return value;
};

/**
 * Formats weight for display, always in kg
 * @param weightInKg - Weight in kilograms
 * @returns Formatted string with unit
 */
export const formatBagWeight = (weightInKg: number): string => {
  if (weightInKg < 1) {
    return `${weightInKg.toFixed(3)} Kg`;
  } else if (weightInKg < 10) {
    return `${weightInKg.toFixed(2)} Kg`;
  } else {
    return `${weightInKg.toFixed(2)} Kg`;
  }
};

/**
 * Validates weight input
 * @param value - The numeric weight value
 * @param unit - The unit of measurement
 * @returns Error message if invalid, null if valid
 */
export const validateWeightInput = (value: number, unit: 'g' | 'kg'): string | null => {
  if (value < 0) {
    return 'Weight cannot be negative';
  }
  
  if (unit === 'g' && value > 100000) {
    return 'Weight in grams seems unusually high. Please verify.';
  }
  
  if (unit === 'kg' && value > 100) {
    return 'Weight in kg seems unusually high. Please verify.';
  }
  
  return null;
};
