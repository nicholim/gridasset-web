/**
 * Centralized Dark Mode CSS Classes
 * 
 * DRY approach to dark mode styling across the application.
 * Import and use these constants instead of repeating class strings.
 */

export const darkMode = {
  // Backgrounds
  bg: {
    primary: 'bg-white dark:bg-gray-800',
    secondary: 'bg-gray-50 dark:bg-gray-700',
    tertiary: 'bg-gray-100 dark:bg-gray-600',
    hover: 'hover:bg-gray-50 dark:hover:bg-gray-700',
    modal: 'bg-white dark:bg-gray-800',
    input: 'bg-white dark:bg-gray-700',
  },
  
  // Text colors
  text: {
    primary: 'text-gray-900 dark:text-white',
    secondary: 'text-gray-600 dark:text-gray-400',
    tertiary: 'text-gray-500 dark:text-gray-500',
    muted: 'text-gray-400 dark:text-gray-600',
  },
  
  // Borders
  border: {
    primary: 'border-gray-200 dark:border-gray-700',
    secondary: 'border-gray-300 dark:border-gray-600',
    input: 'border-gray-300 dark:border-gray-600',
  },
  
  // Common component patterns
  card: 'bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-sm',
  modal: 'bg-white dark:bg-gray-800 rounded-lg shadow-xl',
  input: 'bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400',
  button: {
    primary: 'bg-blue-600 hover:bg-blue-700 text-white',
    secondary: 'bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-900 dark:text-white',
    danger: 'bg-red-600 hover:bg-red-700 text-white',
  },
  
  // Utility combinations
  cardHeader: 'px-5 py-4 border-b border-gray-200 dark:border-gray-700',
  cardBody: 'p-6',
  modalHeader: 'flex justify-between items-center mb-4',
  
  // Table
  table: {
    header: 'bg-gray-50 dark:bg-gray-700/50',
    row: 'hover:bg-gray-50 dark:hover:bg-gray-700/50',
    cell: 'px-4 py-3',
  },
}

// Helper function to combine classes
export function cn(...classes: (string | undefined | null | false)[]): string {
  return classes.filter(Boolean).join(' ')
}
