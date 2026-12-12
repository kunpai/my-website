import { Row, Col, Button, Badge, Popover, OverlayTrigger } from "react-bootstrap";
import publicationsRaw from "/public/jsons/publications.json";
const publications = publicationsRaw.filter(p => p.show_on_website !== false);
import config from "@/website.config.json";
import { generateMLACitation, generateChicagoCitation, generateIEEECitation, generateBibtexCitation } from "@/pages/api/citation";
import CopyIcon from "./copyIcon";
import { useRef, useEffect, useMemo, useState } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/dist/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

// Micro-icons for modernized publication action pill buttons
const CiteQuoteIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="currentColor" className="me-1" viewBox="0 0 16 16" style={{ transform: 'rotate(180deg)' }}>
        <path d="M12 12a1 1 0 0 0 1-1V8.558a1 1 0 0 0-1-1h-1.388c0-.351.021-.703.062-1.054.062-.372.166-.703.31-.992.145-.29.331-.517.559-.683.227-.186.516-.279.868-.279V3c-.579 0-1.085.124-1.52.372a3.322 3.322 0 0 0-1.085.992 4.92 4.92 0 0 0-.62 1.458A7.712 7.712 0 0 0 9 7.558V11a1 1 0 0 0 1 1h2Zm-6 0a1 1 0 0 0 1-1V8.558a1 1 0 0 0-1-1H4.612c0-.351.021-.703.062-1.054.062-.372.166-.703.31-.992.145-.29.331-.517.559-.683.227-.186.516-.279.868-.279V3c-.579 0-1.085.124-1.52.372a3.322 3.322 0 0 0-1.085.992 4.92 4.92 0 0 0-.62 1.458A7.712 7.712 0 0 0 3 7.558V11a1 1 0 0 0 1 1h2Z" />
    </svg>
);

import { getLinkMeta, ExternalArrowIcon } from "./linkMeta";


// Coordinates for the Interactive SVG Research Graph
// Function to dynamically discover topics and calculate SVG coordinates at runtime
const generateGraphData = (pubs) => {
    const coreCategoryTags = (process.env.CONFIG?.publicationCategories && process.env.CONFIG.publicationCategories.length > 0)
        ? process.env.CONFIG.publicationCategories
        : ["Computer Architecture", "Large Language Models (LLMs)", "Software Engineering"];
    
    // Extract unique tags across all publications
    const allTags = new Set();
    pubs.forEach(pub => {
        if (pub.tags) {
            pub.tags.forEach(t => allTags.add(t));
        }
    });
    
    // Sub-topics are all tags that are not main categories
    const subtopicTags = Array.from(allTags).filter(t => !coreCategoryTags.includes(t));
    
    const width = 680;
    const height = 460;
    const xc = width / 2;
    const yc = height / 2;
    
    // Position categories in a central triangle layout
    const rCategory = 85;
    const defaultDescriptions = {
        "Computer Architecture": "Hardware simulation, cryogenic systems, and reproducibility.",
        "Large Language Models (LLMs)": "Vulnerabilities in agentic systems, prompt injections, and multi-agents.",
        "Software Engineering": "Code documentation, repository mining, and model calibration."
    };
    const categoryDescriptions = process.env.CONFIG?.categoryDescriptions || defaultDescriptions;
    
    const categoryNodes = coreCategoryTags.map((tag, i) => {
        const angle = (2 * Math.PI * i) / coreCategoryTags.length - Math.PI / 2;
        return {
            id: tag,
            label: tag,
            x: xc + rCategory * Math.cos(angle),
            y: yc + rCategory * Math.sin(angle),
            size: 24,
            type: "category",
            className: tag === "Computer Architecture" ? "category-arch" : tag === "Large Language Models (LLMs)" ? "category-llm" : "category-se",
            description: categoryDescriptions[tag] || `Core research in ${tag}.`,
            matches: [tag]
        };
    });
    
    // Group sub-topics under core categories based on co-occurrence in papers
    const tagToCategoryMap = {};
    pubs.forEach(pub => {
        if (!pub.tags) return;
        
        const paperCategories = pub.tags.filter(t => coreCategoryTags.includes(t));
        const paperSubtopics = pub.tags.filter(t => !coreCategoryTags.includes(t));
        
        paperSubtopics.forEach(subtopic => {
            if (!tagToCategoryMap[subtopic]) {
                tagToCategoryMap[subtopic] = new Set();
            }
            paperCategories.forEach(cat => {
                tagToCategoryMap[subtopic].add(cat);
            });
        });
    });
    
    // Build connection links
    const links = [];
    Object.keys(tagToCategoryMap).forEach(subtopic => {
        tagToCategoryMap[subtopic].forEach(catId => {
            links.push({ source: catId, target: subtopic });
        });
    });
    
    // Position subtopic nodes in a wider outer circle, fanning them out symmetrically around parent angles
    const rSubtopic = 210;
    
    // Group subtopics by their parent categories combination to spread them symmetrically
    const parentGroupTags = {};
    subtopicTags.forEach(tag => {
        const parents = Array.from(tagToCategoryMap[tag] || []).sort();
        const groupKey = parents.join(",");
        if (!parentGroupTags[groupKey]) {
            parentGroupTags[groupKey] = [];
        }
        parentGroupTags[groupKey].push(tag);
    });
    
    const tagNodes = [];
    Object.keys(parentGroupTags).forEach(groupKey => {
        const tagsInGroup = parentGroupTags[groupKey];
        const parents = groupKey.split(",").filter(Boolean);
        
        let baseAngle = 0;
        if (parents.length > 0) {
            let sumCos = 0;
            let sumSin = 0;
            parents.forEach(pId => {
                const parentNode = categoryNodes.find(n => n.id === pId);
                if (parentNode) {
                    const dx = parentNode.x - xc;
                    const dy = parentNode.y - yc;
                    const len = Math.sqrt(dx*dx + dy*dy);
                    sumCos += dx / len;
                    sumSin += dy / len;
                }
            });
            baseAngle = Math.atan2(sumSin, sumCos);
        } else {
            baseAngle = 0;
        }
        
        const K = tagsInGroup.length;
        const deltaTheta = 0.4; // Spacing in radians (about 23 degrees) so sibling labels clear each other
        
        tagsInGroup.forEach((tag, j) => {
            // Symmetrical offset calculation: e.g. for K=3, offsets are -delta, 0, +delta
            const offset = (j - (K - 1) / 2) * deltaTheta;
            const angle = baseAngle + offset;
            
            tagNodes.push({
                id: tag,
                label: tag,
                x: xc + rSubtopic * Math.cos(angle),
                y: yc + rSubtopic * Math.sin(angle),
                size: 10,
                type: "tag",
                parent: parents.length > 0 ? parents[0] : null,
                matches: [tag],
                parents: parents
            });
        });
    });
    
    return {
        nodes: [...categoryNodes, ...tagNodes],
        links: links,
        tagNodes: tagNodes
    };
};

const { nodes, links, tagNodes } = generateGraphData(publications);

// Interactive SVG Mind Map Graph Component
function ResearchGraph({ activeFilter, onSelectFilter }) {
    const [hoveredNode, setHoveredNode] = useState(null);

    const isConnectionActive = (link) => {
        if (!hoveredNode) return false;
        return link.source === hoveredNode.id || link.target === hoveredNode.id;
    };

    const handleNodeClick = (node) => {
        if (node.type === "category") {
            // Include the category tag itself plus every subtopic that lists this category as a parent,
            // so a category still filters correctly even when all its subtopics are shared with another category.
            const childTags = tagNodes
                .filter(t => (t.parents || []).includes(node.id))
                .flatMap(t => t.matches);
            onSelectFilter({
                type: "tag",
                value: [node.id, ...childTags],
                name: node.label
            });
        } else {
            onSelectFilter({
                type: "tag",
                value: node.matches,
                name: node.label
            });
        }
    };

    return (
        <div className="text-center p-3">
            <svg 
                viewBox="0 0 680 460" 
                width="100%" 
                height="100%" 
                className="research-graph-svg"
                style={{ maxWidth: "680px" }}
            >
                {/* Connections (Links) */}
                <g>
                    {links.map((link, index) => {
                        const sourceNode = nodes.find(n => n.id === link.source);
                        const targetNode = nodes.find(n => n.id === link.target);
                        if (!sourceNode || !targetNode) return null;

                        const active = isConnectionActive(link);
                        const dimmed = hoveredNode && !active;

                        return (
                            <line
                                key={index}
                                x1={sourceNode.x}
                                y1={sourceNode.y}
                                x2={targetNode.x}
                                y2={targetNode.y}
                                className={`graph-link ${active ? 'active-link' : ''} ${dimmed ? 'dimmed-link' : ''}`}
                            />
                        );
                    })}
                </g>

                {/* Nodes */}
                <g>
                    {nodes.map((node) => {
                        const isHovered = hoveredNode && hoveredNode.id === node.id;
                        const isDimmed = hoveredNode && hoveredNode.id !== node.id && 
                            !links.some(l => 
                                (l.source === node.id && l.target === hoveredNode.id) || 
                                (l.target === node.id && l.source === hoveredNode.id)
                            );
                        
                        const isSelected = activeFilter && activeFilter.type === "tag" && activeFilter.name === node.label;
                        
                        return (
                            <g
                                key={node.id}
                                transform={`translate(${node.x}, ${node.y})`}
                                className={`graph-node ${node.className || 'tag-node'} ${isSelected ? 'active' : ''} ${isDimmed ? 'dimmed' : ''}`}
                                onMouseEnter={() => setHoveredNode(node)}
                                onMouseLeave={() => setHoveredNode(null)}
                                onClick={() => handleNodeClick(node)}
                            >
                                <circle 
                                    r={node.size + (isHovered ? 3 : 0)} 
                                    strokeWidth={isHovered ? 2.5 : 1}
                                />
                                <text
                                    y={node.type === "category" ? node.size + 15 : 20}
                                    textAnchor="middle"
                                >
                                    {node.label}
                                </text>
                            </g>
                        );
                    })}
                </g>
            </svg>
            
            <div className="mt-3 text-center" style={{ minHeight: "44px" }}>
                {hoveredNode ? (
                    <div>
                        <strong className="text-secondary" style={{ textTransform: 'uppercase', fontSize: '0.8rem', letterSpacing: '0.5px' }}>
                            {hoveredNode.type === "category" ? "Research Field" : "Subtopic"}
                        </strong>
                        <p className="mb-0 text-muted" style={{ fontSize: '0.9rem' }}>
                            {hoveredNode.type === "category" ? hoveredNode.description : `Click to view publications related to "${hoveredNode.label}"`}
                        </p>
                    </div>
                ) : (
                    <span className="text-muted" style={{ fontSize: '0.85rem' }}>
                        💡 Hover over nodes to highlight connections. Click to filter the papers list.
                    </span>
                )}
            </div>
        </div>
    );
}

const PREFERRED_TYPE_ORDER = ["All", "conference", "journal", "workshop", "preprint", "poster"];

const TYPE_LABELS = {
    "All": "All",
    "conference": "Papers",
    "journal": "Journals",
    "workshop": "Workshops",
    "preprint": "Preprints",
    "poster": "Posters",
};

const TYPE_TO_HASH = {
    "All": "all",
    "conference": "papers",
    "journal": "journals",
    "workshop": "workshops",
    "preprint": "preprints",
    "poster": "posters",
};

const HASH_TO_TYPE = {
    "all": "All",
    "papers": "conference",
    "paper": "conference",
    "conference": "conference",
    "conferences": "conference",
    "journals": "journal",
    "journal": "journal",
    "workshops": "workshop",
    "workshop": "workshop",
    "preprints": "preprint",
    "preprint": "preprint",
    "posters": "poster",
    "poster": "poster",
};

const getTypeLabel = (type) => {
    if (TYPE_LABELS[type]) return TYPE_LABELS[type];
    return type.charAt(0).toUpperCase() + type.slice(1);
};

const getTypeHash = (type) => {
    if (TYPE_TO_HASH[type]) return TYPE_TO_HASH[type];
    return type.toLowerCase().replace(/\s+/g, '-');
};

// Main Publication Component
export default function Publication({ searchQuery, hideGraph = false, defaultType = "All" }) {
    const name = config.name || process.env.CONFIG?.name || "";

    const [selectedType, setSelectedType] = useState(defaultType);
    const [activeFilter, setActiveFilter] = useState(null); // { type: "tag"|"keyword", value: [...], name: "" }
    const [viewMode, setViewMode] = useState(hideGraph ? "compact" : "graph"); // "graph" | "compact"
    const [showToast, setShowToast] = useState(false);

    // Watch for custom copied event
    useEffect(() => {
        const handleCopied = () => {
            setShowToast(true);
            setTimeout(() => {
                setShowToast(false);
            }, 2500);
        };
        window.addEventListener('text-copied', handleCopied);
        return () => window.removeEventListener('text-copied', handleCopied);
    }, []);

    // Extract unique types, sort them by preferred order, and put "All" first
    const publicationTypes = useMemo(() => {
        const types = [...new Set(publications.map(p => p.type))];
        types.sort((a, b) => {
            const idxA = PREFERRED_TYPE_ORDER.indexOf(a);
            const idxB = PREFERRED_TYPE_ORDER.indexOf(b);
            if (idxA !== -1 && idxB !== -1) return idxA - idxB;
            if (idxA !== -1) return -1;
            if (idxB !== -1) return 1;
            return a.localeCompare(b);
        });
        return ["All", ...types];
    }, []);

    const handleTypeSelect = (type) => {
        setSelectedType(type);
        setActiveFilter(null);
        if (typeof window !== 'undefined') {
            const hash = getTypeHash(type);
            if (window.location.hash !== `#${hash}`) {
                window.history.pushState(null, '', `#${hash}`);
            }
        }
    };

    const handleViewModeChange = (mode) => {
        setViewMode(mode);
        if (typeof window !== 'undefined') {
            if (mode === "graph") {
                if (window.location.hash !== '#graph') {
                    window.history.pushState(null, '', '#graph');
                }
            } else {
                const hash = getTypeHash(selectedType);
                if (window.location.hash !== `#${hash}`) {
                    window.history.pushState(null, '', `#${hash}`);
                }
            }
        }
    };

    const handleSelectFilter = (filter) => {
        setSelectedType("All"); // Reset type filter when tag/keyword is clicked
        setActiveFilter(filter);
    };

    const clearFilters = () => {
        setActiveFilter(null);
        setSelectedType("All");
        if (typeof window !== 'undefined') {
            if (window.location.hash !== '#all') {
                window.history.pushState(null, '', '#all');
            }
        }
    };

    // Synchronize selectedType with URL hash (#all, #workshops, #papers, etc.)
    useEffect(() => {
        const onHashChange = () => {
            if (typeof window === 'undefined') return;
            const rawHash = window.location.hash ? window.location.hash.replace(/^#/, '').toLowerCase() : '';
            if (rawHash === 'graph') {
                if (!hideGraph) {
                    setViewMode('graph');
                }
                return;
            }

            if (rawHash && HASH_TO_TYPE[rawHash]) {
                const matchedType = HASH_TO_TYPE[rawHash];
                setSelectedType(matchedType);
                setActiveFilter(null);
                if (!hideGraph) {
                    setViewMode('compact');
                }
            } else if (!rawHash) {
                setSelectedType(defaultType);
                setActiveFilter(null);
                if (!hideGraph) {
                    setViewMode('graph');
                }
            }
        };

        // Check on initial load if hash is present
        if (typeof window !== 'undefined' && window.location.hash) {
            const rawHash = window.location.hash.replace(/^#/, '').toLowerCase();
            if (rawHash === 'graph') {
                if (!hideGraph) setViewMode('graph');
            } else if (HASH_TO_TYPE[rawHash]) {
                setSelectedType(HASH_TO_TYPE[rawHash]);
                setActiveFilter(null);
                if (!hideGraph) setViewMode('compact');
                setTimeout(() => {
                    const pubElement = document.getElementById('publications');
                    if (pubElement) {
                        pubElement.scrollIntoView({ behavior: 'smooth' });
                    }
                }, 250);
            }
        }

        window.addEventListener('hashchange', onHashChange);
        window.addEventListener('popstate', onHashChange);

        return () => {
            window.removeEventListener('hashchange', onHashChange);
            window.removeEventListener('popstate', onHashChange);
        };
    }, [defaultType, hideGraph]);

    const filteredPublications = useMemo(() => {
        let filtered = publications;

        // Apply type filter if active
        if (selectedType !== "All") {
            filtered = filtered.filter(publication => publication.type === selectedType);
        }

        // Apply visual topic filter if active
        if (activeFilter) {
            if (activeFilter.type === "tag") {
                filtered = filtered.filter(publication => 
                    publication.tags && publication.tags.some(tag => 
                        activeFilter.value.includes(tag) || 
                        activeFilter.value.some(v => tag.toLowerCase().includes(v.toLowerCase()))
                    )
                );
            } else if (activeFilter.type === "keyword") {
                const kw = activeFilter.value.toLowerCase();
                filtered = filtered.filter(publication => {
                    const title = (publication.title || '').toLowerCase();
                    const description = (publication.description || '').toLowerCase();
                    const tags = (publication.tags || []).join(' ').toLowerCase();
                    return title.includes(kw) || description.includes(kw) || tags.includes(kw);
                });
            }
        }

        // Apply query search if active
        if (searchQuery && searchQuery.trim()) {
            const query = searchQuery.toLowerCase().trim();
            const queryWords = query.split(/\s+/).filter(word => word.length > 0);

            filtered = filtered.filter(publication => {
                const title = (publication.title || '').toLowerCase();
                const description = (publication.description || '').toLowerCase();
                const authors = (publication.authors || []).join(' ').toLowerCase();
                const conference = (publication.conference || '').toLowerCase();
                const tags = (publication.tags || []).join(' ').toLowerCase();

                return queryWords.some(word =>
                    title.includes(word) ||
                    description.includes(word) ||
                    authors.includes(word) ||
                    conference.includes(word) ||
                    tags.includes(word)
                );
            });
        }

        return filtered;
    }, [searchQuery, selectedType, activeFilter]);

    useEffect(() => {
        // Refresh ScrollTrigger when filteredPublications changes (e.g. on switching tabs)
        // to ensure any scroll-triggered elements below recalculate their positions.
        const timer = setTimeout(() => {
            ScrollTrigger.refresh();
        }, 100);
        return () => clearTimeout(timer);
    }, [filteredPublications]);

    return (
        <div className="publications-container">
            {/* Hidden anchor targets for native deep linking */}
            <div id="all" className="pub-hash-anchor" />
            <div id="papers" className="pub-hash-anchor" />
            <div id="conference" className="pub-hash-anchor" />
            <div id="conferences" className="pub-hash-anchor" />
            <div id="journals" className="pub-hash-anchor" />
            <div id="journal" className="pub-hash-anchor" />
            <div id="workshops" className="pub-hash-anchor" />
            <div id="workshop" className="pub-hash-anchor" />
            <div id="preprints" className="pub-hash-anchor" />
            <div id="preprint" className="pub-hash-anchor" />
            <div id="posters" className="pub-hash-anchor" />
            <div id="poster" className="pub-hash-anchor" />

            {/* Title section */}
            <Row className="align-items-center mb-4">
                <Col>
                    <h1 className="mb-0" id="publications">
                        Publications
                    </h1>
                    {publications.some(p => p.equal_contribution?.length > 0) && (
                        <small className="text-muted">* denotes equal contribution</small>
                    )}
                </Col>
                
                {/* View Mode Switcher */}
                {!hideGraph && (
                    <Col xs="auto" className="d-flex gap-2">
                        <Button
                            variant={viewMode === "graph" ? "secondary" : "outline-secondary"}
                            size="sm"
                            onClick={() => handleViewModeChange("graph")}
                            className="viz-nav-btn"
                        >
                            Topic Graph
                        </Button>
                        <Button
                            variant={viewMode === "compact" ? "secondary" : "outline-secondary"}
                            size="sm"
                            onClick={() => handleViewModeChange("compact")}
                            className="viz-nav-btn"
                        >
                            Standard Feed
                        </Button>
                    </Col>
                )}
            </Row>

            {/* Interactive Panel wrapper */}
            {viewMode === "graph" && (
                <div className="mb-4 viz-card border rounded p-3 shadow-sm">
                    <ResearchGraph activeFilter={activeFilter} onSelectFilter={handleSelectFilter} />
                </div>
            )}

            {/* Active filters display & Standard type buttons */}
            <Row className="align-items-center mb-4">
                <Col>
                    {activeFilter ? (
                        <div className="d-flex align-items-center gap-2">
                            <Badge 
                                bg="secondary" 
                                className="active-filter-badge"
                                onClick={clearFilters}
                                style={{ cursor: "pointer" }}
                            >
                                Active Filter: <strong>{activeFilter.name}</strong> 
                                <i className="bi bi-x-circle ms-2"></i> (Clear)
                            </Badge>
                        </div>
                    ) : (
                        viewMode === "compact" && (
                            <div className="d-flex flex-wrap gap-2">
                                {publicationTypes.map((type, index) => (
                                    <Button
                                        key={index}
                                        variant={selectedType === type ? "secondary" : "outline-secondary"}
                                        size="sm"
                                        onClick={() => handleTypeSelect(type)}
                                        style={{ 
                                            borderRadius: "20px",
                                            padding: "0.25rem 1rem"
                                        }}
                                    >
                                        {getTypeLabel(type)}
                                    </Button>
                                ))}
                            </div>
                        )
                    )}
                </Col>
            </Row>

            {/* Main Publications Feed */}
            {filteredPublications.length === 0 ? (
                <div className="text-center text-muted mt-5">
                    <p>No publications found {searchQuery ? `matching "${searchQuery}"` : ''}.</p>
                    <Button variant="outline-secondary" size="sm" onClick={clearFilters} className="mt-2">
                        Clear All Filters
                    </Button>
                </div>
            ) : (
                filteredPublications.map((publication, index) => (
                    <PublicationTile key={`${publication.title}-${index}`} publication={publication} name={name} />
                ))
            )}

            {/* Slide-in notification toast */}
            <div className={`copied-alert ${showToast ? 'show' : ''}`}>
                ✨ Citation copied to clipboard!
            </div>
        </div>
    )
}

function PublicationTile({ publication, name }) {
    const ref = useRef(null);

    function popover(publication) {
        return (
            <Popover id="popover-basic">
                <Popover.Header as="h3">Cite</Popover.Header>
                <Popover.Body>
                    <Col>
                        <Row>
                            <h6>BibTeX</h6>
                            <CopyIcon>
                                <div className="bibtex-container">
                                    <pre className="bibtex-content">
                                        {generateBibtexCitation(publication)}
                                    </pre>
                                </div>
                            </CopyIcon>
                        </Row>
                    </Col>
                </Popover.Body>
            </Popover>
        )
    };

    useEffect(() => {
        const anim = gsap.from(ref.current, {
            y: 24,
            opacity: 0,
            duration: 0.8,
            ease: 'ease',
            scrollTrigger: {
                trigger: ref.current,
                start: 'top 80%',
            },
        });
        return () => {
            if (anim.scrollTrigger) {
                anim.scrollTrigger.kill();
            }
            anim.kill();
        };
    }, []);

    return (
        <Row className="mb-3 p-2 experience" ref={ref}>
            <Col>
                <Row>
                    <Col>
                        <h5>{publication.title}</h5>
                    </Col>
                    <Col className="d-flex justify-content-end align-items-start gap-2">
                        {(publication.badge || publication.spotlight) && (
                            <h5>
                                <Badge className="spotlight-badge">
                                    {publication.badge || (typeof publication.spotlight === "string" ? publication.spotlight : "Spotlight")}
                                </Badge>
                            </h5>
                        )}
                        <h5>
                            <Badge bg="secondary" style={{ textTransform: "capitalize" }}>
                                {publication.type}
                            </Badge>
                        </h5>
                    </Col>
                </Row>
                <Row>
                    <i>
                        <span variant="secondary">
                            {
                                publication.authors.map((author, index) => {
                                    const isMe = author.includes(name.split(" ")[0]);
                                    const isEqual = (publication.equal_contribution || []).includes(author);
                                    return (
                                        <span key={index}>
                                            <span style={{ textDecoration: isMe ? "underline" : "none", fontWeight: isMe ? "bold" : "normal" }}>
                                                {author}
                                            </span>
                                            {isEqual ? <sup>*</sup> : null}
                                            {index < publication.authors.length - 1 ? ", " : ""}
                                        </span>
                                    );
                                })
                            }
                            {publication.total_authors > publication.authors.length
                                ? ` (${publication.total_authors.toLocaleString("en-US")} authors)`
                                : ""}
                        </span>
                    </i>
                </Row>
                <Row>
                    <b>
                        <span variant="secondary">
                            {publication.conference}
                        </span>
                    </b>
                </Row>
                <Row className="mt-2">
                    <span variant="secondary">
                        {publication.description}
                    </span>
                </Row>
                <div className="mt-3 pub-footer-row">
                    <div className="pub-tags-group">
                        {
                            publication.tags ? publication.tags.map((tag, index) => {
                                return (
                                    <Badge bg="secondary" className="pub-tag-badge" key={index}>
                                        {tag}
                                    </Badge>
                                )
                            }) : null
                        }
                    </div>
                    <div className="pub-actions-group">
                        <OverlayTrigger
                            rootClose
                            trigger="click"
                            placement="bottom"
                            overlay={popover(publication)}
                        >
                            <Button variant="outline-secondary" size="sm" className="pub-action-btn d-inline-flex align-items-center">
                                <CiteQuoteIcon />
                                <span>Cite</span>
                            </Button>
                        </OverlayTrigger>

                        {publication.links && Object.keys(publication.links).map((key, index) => {
                            const meta = getLinkMeta(key, publication.links[key]);
                            return (
                                <Button
                                    key={index}
                                    variant="outline-secondary"
                                    size="sm"
                                    href={publication.links[key]}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="pub-action-btn d-inline-flex align-items-center"
                                >
                                    {meta.icon}
                                    <span>{meta.label}</span>
                                    <ExternalArrowIcon />
                                </Button>
                            );
                        })}
                    </div>
                </div>
            </Col>
        </Row>
    )
}