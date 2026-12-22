import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';

const eslintConfig = [
    ...nextCoreWebVitals,
    {
        // New React Compiler rules from eslint-config-next 16. Existing
        // components predate them, so report as warnings rather than errors.
        rules: {
            'react-hooks/immutability': 'warn',
            'react-hooks/refs': 'warn',
            'react-hooks/set-state-in-effect': 'warn',
        },
    },
    { ignores: ['.next/**', 'out/**', 'public/**', 'lab/**'] },
];

export default eslintConfig;
