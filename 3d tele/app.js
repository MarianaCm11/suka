/**
 * Aura3D - Main Application Script (Three.js Legacy-Compatible Version)
 * Orchestrates 3D model loading, drag-and-drop, UI events, and scene controls.
 * Replaces <model-viewer> with Three.js to support old Smart TVs and mobile browsers.
 */

document.addEventListener('DOMContentLoaded', () => {
  // DOM Elements - Viewer and Wrapper
  const viewerWrapper = document.querySelector('.viewer-wrapper');
  const emptyState = document.getElementById('empty-state');
  const loadingOverlay = document.getElementById('loading-overlay');
  const progressBar = document.getElementById('viewer-progress');
  const updateBar = document.getElementById('viewer-progress-bar');
  const dropOverlay = document.getElementById('drop-overlay');

  // DOM Elements - Upload & File Handling
  const dropZone = document.getElementById('drop-zone');
  const fileInput = document.getElementById('file-input');
  const fileInfoContainer = document.getElementById('file-info-container');
  const fileNameDisplay = document.getElementById('selected-file-name');
  const fileSizeDisplay = document.getElementById('selected-file-size');
  const btnClearFile = document.getElementById('btn-clear-file');

  // DOM Elements - Scene Controls
  const toggleRotate = document.getElementById('toggle-rotate');
  const presetButtons = document.querySelectorAll('.btn-preset');
  const sliderShadow = document.getElementById('slider-shadow');
  const shadowValue = document.getElementById('shadow-value');
  const sliderExposure = document.getElementById('slider-exposure');
  const exposureValue = document.getElementById('exposure-value');
  const btnResetCamera = document.getElementById('btn-reset-camera');

  // DOM Elements - Interaction Guide
  const btnGuideToggle = document.getElementById('btn-guide-toggle');
  const btnCloseGuide = document.getElementById('btn-close-guide');
  const controlsGuidePanel = document.getElementById('controls-guide-panel');

  // DOM Elements - Error Overlay
  const criticalErrorOverlay = document.getElementById('critical-error-overlay');
  const criticalErrorMessage = document.getElementById('critical-error-message');
  const fileProtocolInstructions = document.getElementById('file-protocol-instructions');
  const btnCloseError = document.getElementById('btn-close-error');

  // Active object URL reference (to revoke and prevent memory leaks)
  let currentObjectURL = null;

  // Three.js Core Variables
  let scene, camera, renderer, controls, loadedModel;
  let ambientLight, hemisphereLight, dirLight;
  let autoRotate = true;

  /* ==========================================================================
     Diagnostics & Error Handling
     ========================================================================== */

  // Diagnostic logs array
  const diagnosticLogs = [];
  function logDiagnostic(msg, isError = false) {
    const formatted = `[${new Date().toLocaleTimeString()}] ${isError ? '❌ ERROR' : 'ℹ️ INFO'}: ${msg}`;
    diagnosticLogs.push(formatted);
    console.log(formatted);
    
    // Update pre element
    const logBox = document.getElementById('diagnostic-log');
    if (logBox) {
      logBox.textContent = diagnosticLogs.join('\n');
    }
  }

  // Intercept window errors
  window.addEventListener('error', (event) => {
    logDiagnostic(`${event.message} at ${event.filename}:${event.lineno}`, true);
    showCriticalError(`Error de JavaScript detectado en tiempo de ejecución. Ve los detalles de diagnóstico abajo.`, true);
  });

  // Intercept unhandled promise rejections
  window.addEventListener('unhandledrejection', (event) => {
    logDiagnostic(`Unhandled promise rejection: ${event.reason}`, true);
    showCriticalError(`Promesa rechazada no manejada. El visualizador no pudo cargar algún recurso.`, true);
  });

  function showCriticalError(message, dismissible = false) {
    if (criticalErrorOverlay && criticalErrorMessage) {
      criticalErrorMessage.innerHTML = message;
      criticalErrorOverlay.style.display = 'flex';
      
      // If dismissible, show close button
      if (dismissible && btnCloseError) {
        btnCloseError.style.display = 'block';
      } else if (btnCloseError) {
        btnCloseError.style.display = 'none';
      }
      
      // If it's a file protocol error, show specific instructions
      if (window.location.protocol === 'file:') {
        if (fileProtocolInstructions) {
          fileProtocolInstructions.style.display = 'block';
        }
        criticalErrorMessage.innerHTML = `<strong>Error de Protocolo (file://)</strong>: Has abierto el visualizador directamente como un archivo local en tu navegador. Por razones de seguridad del navegador (CORS), los modelos 3D <strong>no se pueden renderizar</strong> mediante este método.`;
        if (btnCloseError) {
          btnCloseError.style.display = 'none'; // absolute no dismissal for protocol error
        }
      }
    }
  }

  // Wire up close button for error dialog
  if (btnCloseError) {
    btnCloseError.addEventListener('click', () => {
      if (criticalErrorOverlay) {
        criticalErrorOverlay.style.display = 'none';
      }
    });
  }

  // Initial diagnostics logs
  logDiagnostic(`Iniciando visualizador Aura3D...`);
  logDiagnostic(`Protocolo actual: ${window.location.protocol}`);
  logDiagnostic(`Dispositivo/Navegador: ${navigator.userAgent}`);

  // Check WebGL Support
  function isWebGLSupported() {
    try {
      const canvas = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (canvas.getContext('webgl') || canvas.getContext('experimental-webgl')));
    } catch (e) {
      return false;
    }
  }

  const webglOk = isWebGLSupported();
  logDiagnostic(`Soporte de WebGL: ${webglOk ? 'SÍ' : 'NO'}`);

  // Check Libraries
  const threeOk = typeof THREE !== 'undefined';
  logDiagnostic(`Librería Three.js: ${threeOk ? 'Cargada (r' + (THREE.REVISION || 'desconocida') + ')' : 'FALLA (no definida)'}`);
  
  const loaderOk = threeOk && typeof THREE.GLTFLoader !== 'undefined';
  logDiagnostic(`Librería GLTFLoader: ${loaderOk ? 'Cargada' : 'FALLA (no definida)'}`);
  
  const controlsOk = threeOk && typeof THREE.OrbitControls !== 'undefined';
  logDiagnostic(`Librería OrbitControls: ${controlsOk ? 'Cargada' : 'FALLA (no definida)'}`);

  // Protocol check block
  if (window.location.protocol === 'file:') {
    logDiagnostic(`Se detectó protocolo de archivo local (file://). Las peticiones AJAX/Fetch están bloqueadas por CORS.`, true);
    showCriticalError('', false);
    return;
  }

  // WebGL check block
  if (!webglOk) {
    showCriticalError('Tu navegador o dispositivo no soporta WebGL. Esta tecnología es requerida para visualizar modelos 3D.', false);
    return;
  }

  // Libraries check block
  if (!threeOk || !loaderOk || !controlsOk) {
    showCriticalError(
      'No se pudieron cargar una o más librerías de renderizado 3D necesarias (Three.js). ' +
      'Por favor, asegúrate de estar conectado a internet o de que no haya bloqueos de seguridad en tu red local.',
      false
    );
    return;
  }

  /* ==========================================================================
     Three.js Engine Initialization & Animation Loop
     ========================================================================== */

  /**
   * Initializes the Three.js 3D rendering context
   */
  function initThree() {
    const container = document.getElementById('viewer-canvas-container');
    if (!container) return;

    const width = container.clientWidth;
    const height = container.clientHeight || 500;

    // Create Scene
    scene = new THREE.Scene();
    // Neutral dark background
    scene.background = new THREE.Color(0x0e131f); 

    // Create Camera
    camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(0, 0.8, 3.5);

    // Create Renderer
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    
    // Enable shadows
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // High quality color mapping
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = parseFloat(sliderExposure.value) || 1.0;

    // Inject canvas into DOM
    container.innerHTML = ''; // clear any old children
    container.appendChild(renderer.domElement);

    // Orbit Controls
    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.maxPolarAngle = Math.PI / 2 + 0.05; // Lock camera from going too far below floor
    controls.minDistance = 1;
    controls.maxDistance = 15;

    // Set Up Lighting
    ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
    scene.add(ambientLight);

    hemisphereLight = new THREE.HemisphereLight(0xffffff, 0x444444, 0.4);
    scene.add(hemisphereLight);

    dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight.position.set(5, 10, 5);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.bias = -0.001;
    scene.add(dirLight);

    // Add a subtle ground grid helper
    const gridHelper = new THREE.GridHelper(10, 20, 0x00ffcc, 0x242e42);
    gridHelper.position.y = -1.0;
    gridHelper.material.opacity = 0.2;
    gridHelper.material.transparent = true;
    scene.add(gridHelper);

    // Handle viewport resize
    window.addEventListener('resize', onWindowResize);

    // Run animation frame loop
    animate();
  }

  /**
   * Animation update loop
   */
  function animate() {
    requestAnimationFrame(animate);

    // Auto-rotate the model
    if (autoRotate && loadedModel) {
      loadedModel.rotation.y += 0.003;
    }

    if (controls) {
      controls.update();
    }

    if (renderer && scene && camera) {
      renderer.render(scene, camera);
    }
  }

  /**
   * Window resize handler
   */
  function onWindowResize() {
    const container = document.getElementById('viewer-canvas-container');
    if (!container) return;

    const width = container.clientWidth;
    const height = container.clientHeight || 500;

    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
  }

  /* ==========================================================================
     Model Loader (GLTF/GLB)
     ========================================================================== */

  /**
   * Load a GLTF/GLB model from a URL or Object URL
   * @param {string} url 
   */
  function loadModel(url) {
    if (!scene) {
      initThree();
    }

    // Show loading overlay
    loadingOverlay.classList.add('active');
    updateBar.style.width = '0%';
    progressBar.style.display = 'block';

    // Remove existing model
    if (loadedModel) {
      scene.remove(loadedModel);
      loadedModel = null;
    }

    const loader = new THREE.GLTFLoader();
    
    loader.load(
      url,
      (gltf) => {
        loadedModel = gltf.scene;

        // Auto center and scale model dynamically (single pass correct math)
        const box = new THREE.Box3().setFromObject(loadedModel);
        const size = new THREE.Vector3();
        box.getSize(size);
        const center = new THREE.Vector3();
        box.getCenter(center);

        // Calculate scale factor (target 2.0 units)
        const maxDim = Math.max(size.x, size.y, size.z);
        const scale = 2.0 / (maxDim || 1);
        
        console.log('DEBUG 3D:', {
          boxMin: box.min.toArray(),
          boxMax: box.max.toArray(),
          size: size.toArray(),
          center: center.toArray(),
          scale: scale,
          maxDim: maxDim
        });

        // Apply scale
        loadedModel.scale.setScalar(scale);

        // Apply translation directly: center in X and Z, place bottom at Y = -1.0
        loadedModel.position.set(
          -center.x * scale,
          -1.0 - (box.min.y * scale),
          -center.z * scale
        );

        console.log('DEBUG POSITION:', loadedModel.position.toArray()); 

        // Set mesh properties to receive/cast shadows
        loadedModel.traverse((node) => {
          if (node.isMesh) {
            node.castShadow = true;
            node.receiveShadow = true;
            
            // Adjust materials for better shading on older TV processors
            if (node.material) {
              node.material.depthWrite = true;
            }
          }
        });

        scene.add(loadedModel);

        // Transition UI: hide loader and empty state
        loadingOverlay.classList.remove('active');
        progressBar.style.display = 'none';
        viewerWrapper.classList.add('has-model');

        // Reset camera positions to view the model
        resetCameraViewport();

        console.log('Modelo 3D cargado correctamente.');
      },
      (xhr) => {
        // Track download progress
        const total = xhr.total || 163373972; // default to buena2.glb size if headers are missing
        const percent = Math.min((xhr.loaded / total) * 100, 100);
        updateBar.style.width = `${percent}%`;
        
        if (percent >= 100) {
          setTimeout(() => {
            progressBar.style.display = 'none';
          }, 300);
        }
      },
      (err) => {
        console.error('Error al cargar el modelo:', err);
        const errorMsg = err.message || (err.target && err.target.statusText) || 'Error al procesar el archivo (formato inválido o falta de recursos)';
        logDiagnostic(`Error de carga del modelo: ${errorMsg}`, true);
        
        let deviceWarning = '';
        if (window.location.protocol === 'file:') {
          deviceWarning = '<br><br><strong>Posible causa:</strong> Error de CORS. Los navegadores no permiten cargar archivos locales cuando se abre el archivo HTML directamente (file://). Debes usar el servidor web local.';
        } else {
          deviceWarning = '<br><br><strong>Nota para Smart TVs y dispositivos móviles:</strong> El modelo por defecto es extremadamente pesado (155 MB). Si estás en una televisión o dispositivo con poca memoria RAM, es muy probable que el navegador se quede sin memoria o tarde demasiado en procesarlo. Te sugerimos probar subiendo un archivo GLB más liviano (< 20 MB).';
        }
        
        showCriticalError(`No se pudo renderizar el modelo 3D.<br>Detalles: <code>${errorMsg}</code>${deviceWarning}`, true);
        
        loadingOverlay.classList.remove('active');
        progressBar.style.display = 'none';
        clearLoadedModel();
      }
    );
  }

  /**
   * Resets camera and controls target back to original values
   */
  function resetCameraViewport() {
    if (camera && controls) {
      camera.position.set(0, 0.8, 3.5);
      controls.target.set(0, 0, 0);
      controls.update();
    }
  }

  /* ==========================================================================
     File Handling & Drag-and-Drop Logic
     ========================================================================== */

  /**
   * Format file sizes into human-readable strings
   * @param {number} bytes 
   * @returns {string}
   */
  function formatBytes(bytes) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }

  /**
   * Revoke existing Object URL to free up browser memory
   */
  function revokeActiveURL() {
    if (currentObjectURL) {
      URL.revokeObjectURL(currentObjectURL);
      currentObjectURL = null;
    }
  }

  /**
   * Load the selected 3D file into model-viewer
   * @param {File} file 
   */
  function handle3DFile(file) {
    if (!file) return;

    // Validate file extension
    const fileName = file.name.toLowerCase();
    if (!fileName.endsWith('.glb') && !fileName.endsWith('.gltf')) {
      alert('Por favor selecciona un archivo con extensión .glb o .gltf (modelos 3D de Blender).');
      return;
    }

    // Revoke previous URL to release memory
    revokeActiveURL();

    // Create a temporary local URL for the file
    currentObjectURL = URL.createObjectURL(file);

    // Update canvas source
    loadModel(currentObjectURL);

    // Update file information panel
    fileNameDisplay.textContent = file.name;
    fileSizeDisplay.textContent = formatBytes(file.size);
    fileInfoContainer.style.display = 'flex';
  }

  /**
   * Clear loaded model and return to empty state
   */
  function clearLoadedModel() {
    revokeActiveURL();
    if (loadedModel && scene) {
      scene.remove(loadedModel);
      loadedModel = null;
    }
    viewerWrapper.classList.remove('has-model');
    fileInfoContainer.style.display = 'none';
    fileInput.value = ''; // Reset input element
  }

  // Trigger file selection on click in uploader zone
  dropZone.addEventListener('click', () => fileInput.click());

  // Handle standard input file change
  fileInput.addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
      handle3DFile(e.target.files[0]);
    }
  });

  // Handle removal of selected model
  btnClearFile.addEventListener('click', (e) => {
    e.stopPropagation(); // Prevent opening selector again
    clearLoadedModel();
  });

  /* Drag & Drop Event Listeners */
  
  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
  });

  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (e.dataTransfer.types.includes('Files')) {
      viewerWrapper.classList.add('dragover');
    }
  });

  viewerWrapper.addEventListener('dragleave', (e) => {
    const rect = viewerWrapper.getBoundingClientRect();
    if (
      e.clientX < rect.left || 
      e.clientX >= rect.right || 
      e.clientY < rect.top || 
      e.clientY >= rect.bottom
    ) {
      viewerWrapper.classList.remove('dragover');
    }
  });

  viewerWrapper.addEventListener('drop', (e) => {
    e.preventDefault();
    viewerWrapper.classList.remove('dragover');
    
    if (e.dataTransfer.files.length > 0) {
      handle3DFile(e.dataTransfer.files[0]);
    }
  });

  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
  });

  dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('dragover');
  });

  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    
    if (e.dataTransfer.files.length > 0) {
      handle3DFile(e.dataTransfer.files[0]);
    }
  });


  /* ==========================================================================
     Scene Control Customization Panel
     ========================================================================== */

  // Toggle Auto-rotation
  autoRotate = toggleRotate.checked;
  toggleRotate.addEventListener('change', (e) => {
    autoRotate = e.target.checked;
  });

  // Lighting Presets Definitions
  const lightingPresets = {
    'neutral': {
      ambient: 0.5,
      hemi: 0.4,
      dir: 0.8,
      dirColor: 0xffffff,
      ambientColor: 0xffffff
    },
    'sunset': {
      ambient: 0.3,
      hemi: 0.3,
      dir: 1.2,
      dirColor: 0xffaa44, 
      ambientColor: 0xffeedd
    },
    'music-hall': {
      ambient: 0.6,
      hemi: 0.3,
      dir: 0.7,
      dirColor: 0x88ccff, 
      ambientColor: 0xffffff
    },
    'aircraft-hanger': {
      ambient: 0.4,
      hemi: 0.5,
      dir: 1.0,
      dirColor: 0xdddddd,
      ambientColor: 0xcccccc
    }
  };

  presetButtons.forEach(btn => {
    btn.addEventListener('click', (e) => {
      // Remove active class from all presets
      presetButtons.forEach(p => p.classList.remove('active'));
      
      // Add active to current click
      e.target.classList.add('active');
      
      // Update lights according to preset
      const presetName = e.target.getAttribute('data-preset');
      const preset = lightingPresets[presetName] || lightingPresets['neutral'];
      
      if (ambientLight && hemisphereLight && dirLight) {
        ambientLight.intensity = preset.ambient;
        ambientLight.color.setHex(preset.ambientColor);
        hemisphereLight.intensity = preset.hemi;
        dirLight.intensity = preset.dir;
        dirLight.color.setHex(preset.dirColor);
      }
    });
  });

  // Shadow Intensity Slider (controls shadow bias & directional light intensity)
  sliderShadow.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value).toFixed(1);
    shadowValue.textContent = val;
    if (dirLight) {
      dirLight.shadow.bias = -0.001 * val;
      dirLight.intensity = 0.8 * val;
    }
  });

  // Exposure (Brightness) Slider
  sliderExposure.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value).toFixed(1);
    exposureValue.textContent = val;
    if (renderer) {
      renderer.toneMappingExposure = parseFloat(val);
    }
  });

  // Reset Camera Viewport Button
  btnResetCamera.addEventListener('click', () => {
    resetCameraViewport();
    
    // Quick micro-animation feedback on button
    btnResetCamera.classList.add('active');
    setTimeout(() => btnResetCamera.classList.remove('active'), 200);
  });


  /* ==========================================================================
     Interaction Guide Overlay Logic
     ========================================================================== */

  // Toggle Guide Panel visibility
  btnGuideToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    controlsGuidePanel.classList.toggle('active');
  });

  // Close Guide Panel via internal 'X' button
  btnCloseGuide.addEventListener('click', (e) => {
    e.stopPropagation();
    controlsGuidePanel.classList.remove('active');
  });

  // Close guide when clicking anywhere else outside of the panel
  document.addEventListener('click', (e) => {
    if (controlsGuidePanel.classList.contains('active') && 
        !controlsGuidePanel.contains(e.target) && 
        e.target !== btnGuideToggle && 
        !btnGuideToggle.contains(e.target)) {
      controlsGuidePanel.classList.remove('active');
    }
  });


  /* ==========================================================================
     Startup
     ========================================================================== */

  // Initialize Three.js Engine
  initThree();

  // Load preloaded model
  loadModel('buena2.glb');
});
