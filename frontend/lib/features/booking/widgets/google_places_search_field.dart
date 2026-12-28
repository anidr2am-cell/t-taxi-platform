import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../../l10n/app_localizations.dart';
import '../../../theme/app_tokens.dart';
import '../../../widgets/app_ui.dart';
import 'preferred_support_button.dart';
import '../models/airport_shortcuts.dart';
import '../services/registered_airport_service.dart';
import '../models/location_option.dart';
import '../models/place_prediction.dart';
import '../services/booking_analytics.dart';
import '../services/places_api_service.dart';
import '../services/recent_locations_storage.dart';
import 'map_location_picker.dart';
import 'wizard_status_views.dart';

import 'wizard_compact.dart';

class GooglePlacesSearchField extends StatefulWidget {
  final String label;
  final LocationOption? selected;
  final LocationOption? excludedRecentLocation;
  final String languageCode;
  final bool showAirportShortcuts;
  final bool recentNonAirportOnly;
  final String? airportShortcutsLabelKey;
  final bool compact;
  final FocusNode? focusNode;
  final Object? editingResetToken;
  final ValueChanged<LocationOption> onSelected;
  final VoidCallback? onSelectionInvalidated;
  final void Function(String errorCategory)? onSearchFailed;
  final String placeType;
  final PlacesApiService? placesApi;
  final RecentLocationsStorage? recentLocationsStorage;
  final Future<LocationOption?> Function(
    BuildContext context,
    LocationOption? current,
    String languageCode,
  )?
  mapPicker;

  const GooglePlacesSearchField({
    super.key,
    required this.label,
    required this.languageCode,
    required this.onSelected,
    this.onSelectionInvalidated,
    this.selected,
    this.excludedRecentLocation,
    this.showAirportShortcuts = false,
    this.recentNonAirportOnly = false,
    this.airportShortcutsLabelKey,
    this.compact = false,
    this.focusNode,
    this.editingResetToken,
    this.onSearchFailed,
    this.placeType = 'place',
    this.placesApi,
    this.recentLocationsStorage,
    this.mapPicker,
  });

  @override
  State<GooglePlacesSearchField> createState() =>
      _GooglePlacesSearchFieldState();
}

class _GooglePlacesSearchFieldState extends State<GooglePlacesSearchField> {
  late final PlacesApiService _placesApi;
  late final RecentLocationsStorage _recentStorage;
  final _controller = TextEditingController();
  FocusNode? _ownedFocusNode;

  FocusNode get _focusNode => widget.focusNode ?? _ownedFocusNode!;

  Timer? _debounce;
  List<PlacePrediction> _predictions = [];
  List<LocationOption> _recentLocations = [];
  bool _loading = false;
  bool _loadingDetails = false;
  bool _loadingRecents = false;
  bool _showAllRecents = false;
  String? _error;
  bool _editing = false;
  Set<String> _registeredAirportCodes = {};
  int _highlightedIndex = 0;
  int _requestGeneration = 0;

  @override
  void initState() {
    super.initState();
    _placesApi = widget.placesApi ?? PlacesApiService();
    _recentStorage = widget.recentLocationsStorage ?? RecentLocationsStorage();
    if (widget.focusNode == null) {
      _ownedFocusNode = FocusNode();
    }
    _editing = widget.selected == null;
    if (widget.selected != null) {
      _controller.text = widget.selected!.name ?? widget.selected!.displayName;
    }
    _loadRecents();
    {
      registeredAirportCodes()
          .then((codes) {
            if (mounted) setState(() => _registeredAirportCodes = codes);
          })
          .catchError((_) {});
    }
  }

  @override
  void didUpdateWidget(covariant GooglePlacesSearchField oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.editingResetToken != widget.editingResetToken &&
        widget.selected != null) {
      _requestGeneration++;
      _debounce?.cancel();
      _loading = false;
      _loadingDetails = false;
      _editing = false;
      _controller.text = widget.selected!.name ?? widget.selected!.displayName;
      _predictions = const [];
      _error = null;
      _focusNode.unfocus();
      return;
    }
    if (oldWidget.selected == widget.selected) return;

    final selected = widget.selected;
    if (selected == null) {
      if (!_editing) _controller.clear();
      _editing = true;
      return;
    }

    // A parent can select an airport after an asynchronous flight lookup.
    // Keep this widget's editing mode in sync so the selected card appears in
    // the same frame instead of only after the step is recreated.
    _requestGeneration++;
    _debounce?.cancel();
    _loading = false;
    _loadingDetails = false;
    _editing = false;
    _controller.text = selected.name ?? selected.displayName;
    _predictions = const [];
    _error = null;
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _controller.dispose();
    _ownedFocusNode?.dispose();
    super.dispose();
  }

  Future<void> _loadRecents() async {
    setState(() => _loadingRecents = true);
    try {
      final items = await _recentStorage.load();
      if (!mounted) return;
      setState(() {
        _recentLocations = items;
        _loadingRecents = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loadingRecents = false);
    }
  }

  void _startEditing() {
    _requestGeneration++;
    _debounce?.cancel();
    widget.onSelectionInvalidated?.call();
    setState(() {
      _editing = true;
      _predictions = [];
      _error = null;
      _controller.clear();
    });
    _loadRecents();
    _focusNode.requestFocus();
  }

  void _applyLocation(LocationOption location) {
    if (!mounted) return;
    _requestGeneration++;
    _debounce?.cancel();
    widget.onSelected(location);
    setState(() {
      _loadingDetails = false;
      _editing = false;
      _predictions = [];
      _controller.text = location.name ?? location.displayName;
    });
    _focusNode.unfocus();
    _loadRecents();
  }

  Future<void> _selectRecentLocation(LocationOption location) async {
    final generation = ++_requestGeneration;
    _debounce?.cancel();
    if (location.placeId != null &&
        location.placeId!.isNotEmpty &&
        !location.hasCoordinates) {
      setState(() {
        _loadingDetails = true;
        _error = null;
      });
      try {
        final details = await _placesApi.getPlaceDetails(
          placeId: location.placeId!,
          language: widget.languageCode,
        );
        if (!mounted || generation != _requestGeneration) return;
        _applyLocation(LocationOption.fromPlaceDetails(details));
        return;
      } catch (e) {
        if (!mounted || generation != _requestGeneration) return;
        setState(() {
          _loadingDetails = false;
          _error = 'cx_places_error';
        });
        widget.onSearchFailed?.call(
          BookingAnalytics.placeErrorCategory(e, noResults: false),
        );
        return;
      }
    }
    _applyLocation(location);
  }

  void _selectShortcut(LocationOption airport) {
    setState(() {
      _error = null;
      _predictions = [];
    });
    _applyLocation(airport);
  }

  void _onQueryChanged(String query) {
    final generation = ++_requestGeneration;
    _debounce?.cancel();
    setState(() {
      _loadingDetails = false;
      _loading = false;
      _predictions = [];
      _error = null;
    });
    if (query.trim().length < 2) {
      setState(() {
        _predictions = [];
        _error = null;
        _loading = false;
        _highlightedIndex = 0;
      });
      return;
    }

    _debounce = Timer(
      const Duration(milliseconds: 300),
      () => _fetchPredictions(query, generation),
    );
  }

  Future<void> _fetchPredictions(String query, int generation) async {
    if (!mounted || generation != _requestGeneration) return;
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final results = await _placesApi.autocomplete(
        input: query,
        language: widget.languageCode,
      );
      if (!mounted || generation != _requestGeneration) return;
      setState(() {
        _predictions = results;
        _loading = false;
        _highlightedIndex = 0;
      });
      if (results.isEmpty) {
        widget.onSearchFailed?.call('no_results');
      }
    } on OutsideThailandSearch {
      if (!mounted || generation != _requestGeneration) return;
      setState(() {
        _loading = false;
        _predictions = [];
        _error = 'places_th_only';
      });
    } catch (e) {
      if (!mounted || generation != _requestGeneration) return;
      setState(() {
        _loading = false;
        _error = 'cx_places_error';
        _predictions = [];
      });
      widget.onSearchFailed?.call(
        BookingAnalytics.placeErrorCategory(e, noResults: false),
      );
    }
  }

  Future<void> _selectPrediction(PlacePrediction prediction) async {
    final generation = ++_requestGeneration;
    _debounce?.cancel();
    setState(() {
      _loadingDetails = true;
      _error = null;
      _predictions = [];
    });

    try {
      final details = await _placesApi.getPlaceDetails(
        placeId: prediction.placeId,
        language: widget.languageCode,
      );
      if (!mounted || generation != _requestGeneration) return;
      _applyLocation(LocationOption.fromPlaceDetails(details));
    } catch (e) {
      if (!mounted || generation != _requestGeneration) return;
      setState(() {
        _loadingDetails = false;
        _error = 'cx_places_error';
      });
      widget.onSearchFailed?.call(
        BookingAnalytics.placeErrorCategory(e, noResults: false),
      );
    }
  }

  Future<void> _selectFromMap() async {
    _focusNode.unfocus();
    final location =
        await (widget.mapPicker?.call(
              context,
              widget.selected,
              widget.languageCode,
            ) ??
            MapLocationPicker.show(
              context,
              languageCode: widget.languageCode,
              initialLocation: widget.selected,
            ));
    if (!mounted || location == null) return;
    _applyLocation(location);
  }

  KeyEventResult _handleKeyEvent(FocusNode node, KeyEvent event) {
    if (event is! KeyDownEvent || _predictions.isEmpty) {
      return KeyEventResult.ignored;
    }

    if (event.logicalKey == LogicalKeyboardKey.arrowDown) {
      setState(() {
        _highlightedIndex = (_highlightedIndex + 1) % _predictions.length;
      });
      return KeyEventResult.handled;
    }

    if (event.logicalKey == LogicalKeyboardKey.arrowUp) {
      setState(() {
        _highlightedIndex = (_highlightedIndex - 1) % _predictions.length;
      });
      return KeyEventResult.handled;
    }

    if (event.logicalKey == LogicalKeyboardKey.enter) {
      _selectPrediction(_predictions[_highlightedIndex]);
      return KeyEventResult.handled;
    }

    return KeyEventResult.ignored;
  }

  Widget _locationIcon(LocationKind kind) {
    final isAirport = kind == LocationKind.airport;
    return Container(
      width: 36,
      height: 36,
      decoration: BoxDecoration(
        color: isAirport
            ? AppTokens.primary.withValues(alpha: 0.1)
            : AppTokens.accent.withValues(alpha: 0.12),
        borderRadius: AppTokens.borderRadiusSm,
      ),
      child: Icon(
        isAirport ? Icons.flight : Icons.place_outlined,
        color: isAirport ? AppTokens.primary : AppTokens.accent,
        size: 22,
      ),
    );
  }

  List<LocationOption> get _visibleRecents {
    return _recentLocations.where((location) {
      if (widget.recentNonAirportOnly &&
          location.kind == LocationKind.airport) {
        return false;
      }
      return !_sameLocation(location, widget.excludedRecentLocation);
    }).toList();
  }

  bool _sameLocation(LocationOption a, LocationOption? b) {
    if (b == null) return false;
    if (a.id == b.id) return true;
    if ((a.placeId ?? '').isNotEmpty && a.placeId == b.placeId) return true;
    if ((a.code ?? '').isNotEmpty && a.code == b.code && a.kind == b.kind) {
      return true;
    }
    if (a.hasCoordinates && b.hasCoordinates) {
      const epsilon = 0.0001;
      return (a.latitude! - b.latitude!).abs() < epsilon &&
          (a.longitude! - b.longitude!).abs() < epsilon;
    }
    return false;
  }

  Widget _airportShortcuts(AppLocalizations l10n) {
    final labelKey = widget.airportShortcutsLabelKey ?? 'airport_shortcuts';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          l10n.t(labelKey),
          style: const TextStyle(
            fontSize: 13,
            color: AppTokens.textSecondary,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 6),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: AirportShortcuts.thailandAirports
              .where((a) => _registeredAirportCodes.contains(a.code))
              .map((airport) {
                return OutlinedButton(
                  onPressed: _loadingDetails
                      ? null
                      : () => _selectShortcut(airport),
                  child: Text(airport.code ?? airport.displayName),
                );
              })
              .toList(),
        ),
        const SizedBox(height: 16),
      ],
    );
  }

  Widget _recentSection(AppLocalizations l10n) {
    final recents = _visibleRecents;
    if (_loadingRecents) {
      return const Padding(
        padding: EdgeInsets.only(bottom: 12),
        child: SizedBox(
          height: 24,
          width: 24,
          child: CircularProgressIndicator(strokeWidth: 2),
        ),
      );
    }
    if (recents.isEmpty) return const SizedBox.shrink();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          l10n.t(
            widget.recentNonAirportOnly
                ? 'recent_non_airport_places'
                : 'recent_locations',
          ),
          style: const TextStyle(
            fontSize: 13,
            color: AppTokens.textSecondary,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 8),
        ...(_showAllRecents ? recents : recents.take(2)).map((location) {
          return Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: AppUi.surfaceCard(
              onTap: _loadingDetails
                  ? null
                  : () => _selectRecentLocation(location),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              child: Row(
                children: [
                  _locationIcon(location.kind),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          location.name ?? location.displayName,
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        if (location.address != null &&
                            location.address!.isNotEmpty)
                          Text(
                            location.address!,
                            style: const TextStyle(
                              color: AppTokens.textSecondary,
                              fontSize: 13,
                            ),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          );
        }),
        if (recents.length > 2)
          TextButton.icon(
            onPressed: () => setState(() => _showAllRecents = !_showAllRecents),
            icon: Icon(_showAllRecents ? Icons.expand_less : Icons.expand_more),
            label: Text(
              l10n.t(_showAllRecents ? 'ux_show_less' : 'ux_more_places'),
            ),
          ),
        const SizedBox(height: 12),
      ],
    );
  }

  Widget _selectedCard(AppLocalizations l10n) {
    final location = widget.selected!;
    return AppUi.selectedInfoCard(
      title: location.name ?? location.displayName,
      subtitle: location.address,
      meta: location.kind == LocationKind.airport
          ? l10n.t('airport')
          : l10n.t('selected_location'),
      icon: location.kind == LocationKind.airport
          ? Icons.flight
          : Icons.place_outlined,
      changeLabel: l10n.t('change_location'),
      changeButtonKey: Key('route_${widget.placeType}_change_button'),
      onChange: _startEditing,
      loading: _loadingDetails,
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;

    if (!_editing && widget.selected != null) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (!widget.compact) ...[
            Text(
              widget.label,
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 6),
          ],
          if (_loadingDetails)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 16),
              child: WizardLoadingView(
                message: l10n.t('loading_place_details'),
              ),
            )
          else
            _selectedCard(l10n),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Column(
                children: [
                  AppUi.errorState(message: l10n.t(_error!)),
                  const PreferredSupportButton(),
                ],
              ),
            ),
        ],
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (!widget.compact) ...[
          Text(
            widget.label,
            style: const TextStyle(fontWeight: FontWeight.w600),
          ),
          const SizedBox(height: 6),
        ],
        if (widget.showAirportShortcuts) _airportShortcuts(l10n),
        Focus(
          onKeyEvent: _handleKeyEvent,
          child: Semantics(
            label: widget.label,
            textField: true,
            child: TextField(
              controller: _controller,
              focusNode: _focusNode,
              scrollPadding: WizardCompact.fieldScrollPadding,
              decoration: widget.compact
                  ? WizardCompact.inputDecoration(
                      label: widget.label,
                      hint: l10n.t('search_place'),
                      prefixIcon: const Icon(Icons.search, size: 20),
                    )
                  : InputDecoration(
                      hintText: l10n.t('search_place'),
                      prefixIcon: const Icon(Icons.search),
                      suffixIcon: _loading || _loadingDetails
                          ? const Padding(
                              padding: EdgeInsets.all(12),
                              child: SizedBox(
                                width: 20,
                                height: 20,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                ),
                              ),
                            )
                          : null,
                    ),
              onChanged: _onQueryChanged,
            ),
          ),
        ),
        if (_loadingDetails)
          Semantics(
            liveRegion: true,
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Text(l10n.t('loading_place_details')),
            ),
          ),
        if (_controller.text.trim().isEmpty) _recentSection(l10n),
        if (_loading && _controller.text.trim().length >= 2)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Row(
              children: [
                const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    l10n.t('wizard_places_searching'),
                    style: const TextStyle(color: AppTokens.textSecondary),
                  ),
                ),
              ],
            ),
          ),
        const SizedBox(height: 8),
        SizedBox(
          width: double.infinity,
          child: OutlinedButton.icon(
            key: const ValueKey('select_location_on_map'),
            onPressed: _loadingDetails ? null : _selectFromMap,
            icon: const Icon(Icons.map_outlined),
            label: Text(l10n.t('select_on_map')),
          ),
        ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Column(
              children: [
                WizardErrorView(
                  message: _error!,
                  onRetry: _error != 'places_th_only' && _controller.text.length >= 2
                      ? () => _fetchPredictions(
                          _controller.text,
                          ++_requestGeneration,
                        )
                      : null,
                ),
                const PreferredSupportButton(),
              ],
            ),
          ),
        if (!_loading &&
            _controller.text.trim().length >= 2 &&
            _predictions.isEmpty &&
            _error == null &&
            !_loadingDetails)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: WizardEmptyView(
              message: l10n.t('wizard_places_no_results_hint'),
            ),
          ),
        if (_predictions.isNotEmpty)
          Container(
            margin: const EdgeInsets.only(top: 4),
            constraints: const BoxConstraints(maxHeight: 280),
            decoration: BoxDecoration(
              color: AppTokens.surface,
              borderRadius: AppTokens.borderRadiusMd,
              border: Border.all(color: AppTokens.border),
              boxShadow: AppTokens.cardShadow(),
            ),
            child: ListView.builder(
              shrinkWrap: true,
              itemCount: _predictions.length,
              itemBuilder: (context, index) {
                final item = _predictions[index];
                final highlighted = index == _highlightedIndex;
                return Material(
                  color: highlighted
                      ? AppTokens.primary.withValues(alpha: 0.08)
                      : null,
                  child: ListTile(
                    leading: _locationIcon(LocationKind.place),
                    title: Text(
                      item.mainText,
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                    subtitle: item.secondaryText.isNotEmpty
                        ? Text(item.secondaryText)
                        : null,
                    onTap: () => _selectPrediction(item),
                  ),
                );
              },
            ),
          ),
      ],
    );
  }
}
