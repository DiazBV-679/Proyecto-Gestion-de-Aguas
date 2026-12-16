import { SelectFilter, FilterGroup } from '../UI/FilterGroup.jsx';
import { TIPO_TRANSMISION, TIPO_TRANSMISION_LABEL } from '../../constants/tipoTransmision.js';
import { OPCIONES_ULTIMA_MEDICION } from '../../utils/filterUtils.js';
import { FILTER_CONFIG } from '../../constants/apiEndpoints.js';
import { provinciasDeRegion, comunasDeProvincia } from '../../constants/divisionPolitica.js';

const EyeIcon = () => (
  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12,9A3,3 0 0,1 15,12A3,3 0 0,1 12,15A3,3 0 0,1 9,12A3,3 0 0,1 12,9M12,4.5C17,4.5 21.27,7.61 23,12C21.27,16.39 17,19.5 12,19.5C7,19.5 2.73,16.39 1,12C2.73,7.61 7,4.5 12,4.5M3.18,12C4.83,15.36 8.24,17.5 12,17.5C15.76,17.5 19.17,15.36 20.82,12C19.17,8.64 15.76,6.5 12,6.5C8.24,6.5 4.83,8.64 3.18,12Z"/>
  </svg>
);

const EyeOffIcon = () => (
  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M11.83,9L15,12.16C15,12.11 15,12.05 15,12A3,3 0 0,0 12,9C11.94,9 11.89,9 11.83,9M7.53,9.8L9.08,11.35C9.03,11.56 9,11.77 9,12A3,3 0 0,0 12,15C12.22,15 12.44,14.97 12.65,14.92L14.2,16.47C13.53,16.8 12.79,17 12,17A5,5 0 0,1 7,12C7,11.21 7.2,10.47 7.53,9.8M2,4.27L4.28,6.55L4.73,7C3.08,8.3 1.78,10 1,12C2.73,16.39 7,19.5 12,19.5C13.55,19.5 15.03,19.2 16.38,18.66L16.81,19.08L19.73,22L21,20.73L3.27,3M12,7A5,5 0 0,1 17,12C17,12.64 16.87,13.26 16.64,13.82L19.57,16.75C21.07,15.5 22.27,13.86 23,12C21.27,7.61 17,4.5 12,4.5C10.6,4.5 9.26,4.75 8,5.2L10.17,7.35C10.74,7.13 11.35,7 12,7Z"/>
  </svg>
);

export const RegionFilter = ({ filtros, handleFiltroChange, regionesUnicas }) => (
  <SelectFilter
    label="Región:"
    name="region"
    value={filtros.region}
    onChange={handleFiltroChange}
    options={regionesUnicas}
  />
);

export const CuencaFilter = ({ filtros, handleFiltroChange, cuencasUnicas }) => (
  <SelectFilter
    label="Cuenca:"
    name="cuenca"
    value={filtros.cuenca}
    onChange={handleFiltroChange}
    options={cuencasUnicas}
  />
);

export const SubcuencaFilter = ({ filtros, handleFiltroChange, subcuencasUnicas }) => (
  <SelectFilter
    label="Subcuenca:"
    name="subcuenca"
    value={filtros.subcuenca}
    onChange={handleFiltroChange}
    options={subcuencasUnicas}
  />
);

export const SubsubcuencaFilter = ({ filtros, handleFiltroChange, subsubcuencasUnicas }) => (
  subsubcuencasUnicas?.length > 0 ? (
    <SelectFilter
      label="Subsubcuenca:"
      name="subsubcuenca"
      value={filtros.subsubcuenca ?? ""}
      onChange={handleFiltroChange}
      options={subsubcuencasUnicas}
    />
  ) : null
);

export const TipoPuntoFilter = ({ filtros, handleFiltroChange }) => (
  <SelectFilter
    label="Naturaleza de la obra:"
    name="pozo"
    value={filtros.pozo ?? ""}
    onChange={handleFiltroChange}
    options={[
      { value: "true", label: "Extracción subterránea" },
      { value: "false", label: "Extracción superficial" }
    ]}
    placeholder="-- Todos --"
  />
);

export const ShacFilter = ({
  filtros,
  handleFiltroChange,
  shacsDisponibles = [],
  showShacLayer = false,
  onToggleShacLayer
}) => (
  <FilterGroup label="SHAC:">
    <div className="flex items-center gap-2">
      {/* min-w-0: sin esto el select no baja de su ancho de contenido (el nombre
          de SHAC más largo) y empuja el botón fuera del panel, que lo recorta. */}
      <select
        className="flex-1 min-w-0 p-2 border rounded"
        name="shac"
        value={filtros.shac ?? ""}
        onChange={handleFiltroChange}
      >
        <option value="">-- Todos --</option>
        {shacsDisponibles.map((option, index) => (
          <option key={index} value={option.value ?? option}>
            {option.label ?? option}
          </option>
        ))}
      </select>
      {onToggleShacLayer && (
        <button
          type="button"
          onClick={onToggleShacLayer}
          aria-pressed={showShacLayer}
          aria-label={showShacLayer ? 'Ocultar capa SHAC en el mapa' : 'Mostrar capa SHAC en el mapa'}
          title={showShacLayer ? 'Ocultar capa SHAC en el mapa' : 'Mostrar capa SHAC en el mapa'}
          className={`shrink-0 p-2 rounded border transition-colors cursor-pointer flex items-center justify-center ${
            showShacLayer
              ? 'bg-cyan-600 border-cyan-700 text-white hover:bg-cyan-700'
              : 'bg-white border-gray-300 text-gray-600 hover:bg-gray-100'
          }`}
        >
          {showShacLayer ? <EyeIcon /> : <EyeOffIcon />}
        </button>
      )}
    </div>
  </FilterGroup>
);

export const AprFilter = ({ filtros, handleFiltroChange }) => (
  <SelectFilter
    label="Servicio Sanitario Rural:"
    name="apr"
    value={filtros.apr ?? ""}
    onChange={handleFiltroChange}
    options={[
      { value: "true", label: "Sí" },
      { value: "false", label: "No" }
    ]}
    placeholder="-- Todos --"
  />
);

export const JuntaFilter = ({ filtros, handleFiltroChange, juntasDisponibles = [] }) => (
  <SelectFilter
    label="Junta de Vigilancia:"
    name="id_junta"
    value={filtros.id_junta ?? ""}
    onChange={handleFiltroChange}
    options={juntasDisponibles}
    placeholder="-- Todas --"
  />
);

export const CodigoObraFilter = ({ filtros, setFiltros }) => (
  <div className="mb-4">
    <label htmlFor="filtro-codigo-obra" className="block font-medium mb-1">Buscar código de obra:</label>
    <input
      id="filtro-codigo-obra"
      type="text"
      autoComplete="off"
      placeholder="Ej: PB-1234"
      value={filtros.codigo_obra || ''}
      onChange={(e) => {
        setFiltros(prev => ({
          ...prev,
          codigo_obra: e.target.value
        }));
      }}
      className="w-full min-h-10 rounded border border-gray-300 bg-white px-3 py-2 text-base sm:text-sm text-gray-900
        placeholder:text-gray-500 hover:border-gray-500
        focus:border-cyan-700 focus:outline-none focus:ring-2 focus:ring-cyan-600/40"
    />
  </div>
);

const SI_NO = [
  { value: 'true', label: 'Sí' },
  { value: 'false', label: 'No' },
];

const CLASE_INPUT =
  'w-full min-h-10 rounded border border-gray-300 bg-white px-3 py-2 text-base sm:text-sm text-gray-900 ' +
  'placeholder:text-gray-500 hover:border-gray-500 focus:border-cyan-700 focus:outline-none focus:ring-2 focus:ring-cyan-600/40';

const CLAVES_MAS_FILTROS = [
  'provincia', 'comuna', 'canal_transmision', 'habilitada', 'con_derecho', 'parte_junta',
  'representa_junta', 'caudal_minimo', 'caudal_maximo', 'ultima_medicion',
];

/** Cuántos de los "Más filtros" están aplicados (0 = ninguno). */
export const contarMasFiltros = (filtros) =>
  CLAVES_MAS_FILTROS.filter((k) => filtros[k] !== undefined && filtros[k] !== '').length;

/**
 * Filtros secundarios, plegados bajo "Más filtros" para que el panel no se alargue:
 * el resumen dice cuántos hay activos aunque esté cerrado.
 */
export const MasFiltros = ({ filtros, setFiltros, handleFiltroChange }) => {
  const activos = contarMasFiltros(filtros);
  const limpiar = () => setFiltros((prev) => ({
    ...prev,
    ...Object.fromEntries(CLAVES_MAS_FILTROS.map((k) => [k, FILTER_CONFIG.DEFAULT_FILTERS[k]])),
  }));

  return (
    <details className="group mb-4 rounded border border-gray-300 bg-gray-50" open={activos > 0}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 font-medium text-slate-800 select-none [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-cyan-700">
        <span>Más filtros</span>
        <span className="flex items-center gap-2">
          {activos > 0 && (
            <span className="rounded-full bg-cyan-700 px-2 py-0.5 text-xs font-semibold text-white">
              {activos} {activos === 1 ? 'activo' : 'activos'}
            </span>
          )}
          <svg className="h-4 w-4 transition-transform motion-reduce:transition-none group-open:rotate-180" viewBox="0 0 20 20"
               fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 8l5 5 5-5" />
          </svg>
        </span>
      </summary>

      <div className="border-t border-gray-300 bg-white px-3 pt-4">
        {/* Provincia y comuna dependen de su padre: los códigos de la DGA se repiten entre regiones y
            provincias, así que solo se ofrecen las que pertenecen a lo elegido arriba. */}
        <SelectFilter
          label="Provincia:"
          name="provincia"
          value={filtros.provincia ?? ''}
          onChange={handleFiltroChange}
          options={provinciasDeRegion(filtros.region)}
          disabled={!filtros.region}
          ayuda={!filtros.region ? 'Elige primero una región.' : null}
        />
        <SelectFilter
          label="Comuna:"
          name="comuna"
          value={filtros.comuna ?? ''}
          onChange={handleFiltroChange}
          options={comunasDeProvincia(filtros.region, filtros.provincia)}
          disabled={!filtros.provincia}
          ayuda={!filtros.provincia ? 'Elige primero una provincia.' : null}
        />
        <SelectFilter
          label={`${TIPO_TRANSMISION_LABEL}:`}
          name="canal_transmision"
          value={filtros.canal_transmision ?? ''}
          onChange={handleFiltroChange}
          options={Object.entries(TIPO_TRANSMISION).map(([value, label]) => ({ value, label }))}
          placeholder="-- Todos --"
        />
        <SelectFilter
          label="Con derechos concedidos:"
          name="con_derecho"
          value={filtros.con_derecho ?? ''}
          onChange={handleFiltroChange}
          options={SI_NO}
          placeholder="-- Todas --"
        />
        <SelectFilter
          label="Obra habilitada:"
          name="habilitada"
          value={filtros.habilitada ?? ''}
          onChange={handleFiltroChange}
          options={SI_NO}
          placeholder="-- Todas --"
        />
        <SelectFilter
          label="Parte de una junta:"
          name="parte_junta"
          value={filtros.parte_junta ?? ''}
          onChange={handleFiltroChange}
          options={SI_NO}
          placeholder="-- Todas --"
        />
        <SelectFilter
          label="Representa a una junta:"
          name="representa_junta"
          value={filtros.representa_junta ?? ''}
          onChange={handleFiltroChange}
          options={SI_NO}
          placeholder="-- Todas --"
        />
        <SelectFilter
          label="Última medición:"
          name="ultima_medicion"
          value={filtros.ultima_medicion ?? ''}
          onChange={handleFiltroChange}
          options={OPCIONES_ULTIMA_MEDICION}
          placeholder="-- Cualquiera --"
        />

        <fieldset className="mb-4">
          <legend className="mb-2 block font-medium">Caudal promedio (L/s):</legend>
          <div className="flex items-center gap-2">
            <input
              type="number" inputMode="decimal" min="0" step="any" name="caudal_minimo"
              aria-label="Caudal promedio mínimo (L/s)" placeholder="Mín."
              value={filtros.caudal_minimo ?? ''} onChange={handleFiltroChange} className={CLASE_INPUT}
            />
            <span aria-hidden="true" className="text-slate-500">a</span>
            <input
              type="number" inputMode="decimal" min="0" step="any" name="caudal_maximo"
              aria-label="Caudal promedio máximo (L/s)" placeholder="Máx."
              value={filtros.caudal_maximo ?? ''} onChange={handleFiltroChange} className={CLASE_INPUT}
            />
          </div>
        </fieldset>

        {activos > 0 && (
          <button
            type="button" onClick={limpiar}
            className="mb-4 min-h-9 pointer-coarse:min-h-11 text-sm font-medium text-cyan-800 underline underline-offset-2 hover:text-cyan-900 cursor-pointer"
          >
            Quitar estos filtros
          </button>
        )}
      </div>
    </details>
  );
};
