import React from 'react';

export const FilterGroup = ({ label, children, className = '' }) => (
  <div className={`mb-4 ${className}`}>
    {label && <label className="block font-medium mb-2">{label}</label>}
    {children}
  </div>
);

export const SelectFilter = ({ label, name, value, onChange, options, placeholder = "-- Todas --", disabled = false, ayuda = null }) => (
  <FilterGroup label={label}>
    <select
      className="w-full p-2 border rounded disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-500"
      disabled={disabled}
      name={name}
      value={value}
      onChange={onChange}
    >
      <option value="">{placeholder}</option>
      {options.map((option, index) => (
        <option key={index} value={option.value || option}>
          {option.label || option}
        </option>
      ))}
    </select>
    {ayuda && <p className="mt-1 text-xs text-gray-500">{ayuda}</p>}
  </FilterGroup>
);