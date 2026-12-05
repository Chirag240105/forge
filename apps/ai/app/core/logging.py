import structlog


def configure_logging() -> None:
    """Configures structlog for ISO-timestamped JSON logs suitable for cloud log aggregators."""
    structlog.configure(
        processors=[
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.processors.add_log_level,
            structlog.processors.JSONRenderer(),
        ]
    )


def get_logger(name: str):
    """Returns a bound structlog logger tagged with the calling module name."""
    return structlog.get_logger(name)
